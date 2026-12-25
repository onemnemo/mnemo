using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using Mnemo.Sync;

namespace Mnemo.Sync.Merge;

/// <summary>
/// Three-way merges of JSON entity bodies. Every function here gives the same result with local and remote swapped
/// because only the stamp of each side breaks a tie.
/// </summary>
public static class JsonMerge
{
    /// <summary>
    /// Merges two objects field by field. A field changed on one side takes that side. A field changed differently on
    /// both takes the newer stamp.
    /// </summary>
    public static string MergeObject(string? baseJson, string localJson, string localHlc, string remoteJson, string remoteHlc)
    {
        var merged = MergeFields(AsObject(baseJson), AsObject(localJson), localHlc, AsObject(remoteJson), remoteHlc);
        return Canonical(merged);
    }

    /// <summary>
    /// Merges a document with plain fields and an array of blocks. Blocks merge by id and edits to different blocks
    /// never conflict. A block edited on both sides merges field by field and its <c>spans</c> merge word by word.
    /// When both sides changed the same thing the block is kept twice. The newer stamp keeps the id. The other
    /// becomes a flagged copy whose id comes from the original id and the copied content. Every device therefore makes
    /// the same copy. An edit beats a delete.
    /// </summary>
    public static string MergeBlockDocument(
        string? baseJson,
        string localJson,
        string localHlc,
        string remoteJson,
        string remoteHlc,
        IReadOnlyList<string>? olderBases = null) =>
        Canonical(MergeKeyedDocument(
            AsObject(baseJson), AsObject(localJson), localHlc, AsObject(remoteJson), remoteHlc,
            new[] { new KeyedArray("blocks", "id") }, keepBothOnClash: true, olderBases));

    /// <summary>An array of objects that are told apart by one id property.</summary>
    public readonly record struct KeyedArray(string Property, string IdProperty);

    /// <summary>
    /// Merges an object whose listed properties are arrays of items with an id, such as the elements and edges of a
    /// mind map. Items merge by id and an edit beats a delete. With <paramref name="keepBothOnClash"/> false an item
    /// changed differently on both sides takes the newer stamp. That is for items that cannot have a copy because
    /// something else checks their ids.
    /// </summary>
    /// <param name="olderBases">Older common ancestors, newest first. An item one side still holds as it was in one
    /// of them is unchanged on that side and the version of the other side wins.</param>
    public static JsonObject MergeKeyedDocument(
        JsonObject baseObject,
        JsonObject local,
        string localHlc,
        JsonObject remote,
        string remoteHlc,
        IReadOnlyList<KeyedArray> arrays,
        bool keepBothOnClash,
        IReadOnlyList<string>? olderBases = null)
    {
        var older = (olderBases ?? Array.Empty<string>()).Select(AsObject).ToList();
        var result = MergeFields(baseObject, local, localHlc, remote, remoteHlc, arrays.Select(a => a.Property).ToHashSet(StringComparer.Ordinal));
        var stamps = Hlc.Compare(localHlc, remoteHlc);

        foreach (var (blocksProperty, idProperty) in arrays)
        {
            if (local[blocksProperty] is null && remote[blocksProperty] is null
                && Index(baseObject[blocksProperty] as JsonArray, idProperty).Count == 0)
                continue;
            var history = new List<Dictionary<string, JsonNode>> { Index(baseObject[blocksProperty] as JsonArray, idProperty) };
            history.AddRange(older.Select(o => Index(o[blocksProperty] as JsonArray, idProperty)));
            result[blocksProperty] = MergeArray(
                baseObject[blocksProperty] as JsonArray, local[blocksProperty] as JsonArray, remote[blocksProperty] as JsonArray,
                idProperty, stamps, keepBothOnClash, history);
        }
        return result;
    }

    private static JsonArray MergeArray(
        JsonArray? baseArray, JsonArray? localArray, JsonArray? remoteArray, string idProperty, int stamps, bool keepBothOnClash,
        List<Dictionary<string, JsonNode>>? history = null)
    {
        var localWins = stamps > 0;
        var baseBlocks = Index(baseArray, idProperty);
        var localBlocks = Index(localArray, idProperty);
        var remoteBlocks = Index(remoteArray, idProperty);

        var chosen = new Dictionary<string, JsonNode>(StringComparer.Ordinal);
        var copyOf = new Dictionary<string, string>(StringComparer.Ordinal);
        var ids = new SortedSet<string>(localBlocks.Keys.Concat(remoteBlocks.Keys), StringComparer.Ordinal);
        foreach (var id in ids)
        {
            localBlocks.TryGetValue(id, out var localItem);
            remoteBlocks.TryGetValue(id, out var remoteItem);
            baseBlocks.TryGetValue(id, out var baseItem);

            if (JsonNode.DeepEquals(localItem, remoteItem))
            {
                Add(chosen, id, localItem);
            }
            else if (JsonNode.DeepEquals(localItem, baseItem))
            {
                Add(chosen, id, remoteItem);
            }
            else if (JsonNode.DeepEquals(remoteItem, baseItem))
            {
                Add(chosen, id, localItem);
            }
            else if (localItem is null || remoteItem is null)
            {
                Add(chosen, id, localItem ?? remoteItem);
            }
            else if (Stale(history, id, localItem, remoteItem) is { } stale)
            {
                Add(chosen, id, stale == 0 ? remoteItem : localItem);
            }
            else if (!keepBothOnClash)
            {
                Add(chosen, id, localWins ? localItem : remoteItem);
            }
            else if (TryMergeBlock(baseItem as JsonObject, (JsonObject)localItem, (JsonObject)remoteItem, idProperty, stamps) is { } joined)
            {
                Add(chosen, id, joined);
            }
            else
            {
                var winner = localWins ? localItem : remoteItem;
                var loser = localWins ? remoteItem : localItem;
                var copyId = ConflictId(id, loser, idProperty);
                var copy = loser.DeepClone().AsObject();
                copy[idProperty] = copyId;
                copy["conflict"] = true;
                Add(chosen, id, winner);
                chosen[copyId] = copy;
                copyOf[copyId] = id;
            }
        }

        var order = Order(chosen.Keys, IdsInOrder(localArray, idProperty), IdsInOrder(remoteArray, idProperty), copyOf);
        var array = new JsonArray();
        foreach (var id in order)
            array.Add(chosen[id].DeepClone());
        return array;
    }

    /// <summary>
    /// The side that still holds an item as some common ancestor had it. 0 is local, 1 is remote and null is neither.
    /// When both do the side that matches the older ancestor is the stale one. That gives the same answer with the
    /// sides swapped.
    /// </summary>
    private static int? Stale(List<Dictionary<string, JsonNode>>? history, string id, JsonNode localItem, JsonNode remoteItem)
    {
        if (history is null)
            return null;
        int Age(JsonNode side)
        {
            for (var i = 0; i < history.Count; i++)
            {
                if (history[i].TryGetValue(id, out var past) && JsonNode.DeepEquals(past, side))
                    return i;
            }
            return -1;
        }
        var local = Age(localItem);
        var remote = Age(remoteItem);
        if (local < 0 && remote < 0)
            return null;
        if (remote < 0 || (local >= 0 && local > remote))
            return 0;
        return 1;
    }

    /// <summary>
    /// Joins two different edits of one block when they do not touch the same thing. The text in <see
    /// cref="SpansProperty"/> merges word by word and the blocks in <see cref="ChildrenProperty"/> merge by id. Any
    /// other field merges as a whole. Null when the edits clash.
    /// </summary>
    private static JsonObject? TryMergeBlock(JsonObject? baseObject, JsonObject local, JsonObject remote, string idProperty, int stamps)
    {
        if (baseObject is null)
            return null;
        var keys = new SortedSet<string>(local.Select(p => p.Key).Concat(remote.Select(p => p.Key)), StringComparer.Ordinal);
        var merged = new JsonObject();
        foreach (var key in keys)
        {
            local.TryGetPropertyValue(key, out var localValue);
            remote.TryGetPropertyValue(key, out var remoteValue);
            baseObject.TryGetPropertyValue(key, out var baseValue);
            JsonNode? pick;
            if (JsonNode.DeepEquals(localValue, remoteValue))
                pick = localValue;
            else if (JsonNode.DeepEquals(localValue, baseValue))
                pick = remoteValue;
            else if (JsonNode.DeepEquals(remoteValue, baseValue))
                pick = localValue;
            else if (key == SpansProperty && baseValue is JsonArray baseSpans && localValue is JsonArray localSpans && remoteValue is JsonArray remoteSpans)
                pick = SpanMerge.TryMerge(baseSpans, localSpans, remoteSpans, stamps);
            else if (key == ChildrenProperty && localValue is JsonArray localChildren && remoteValue is JsonArray remoteChildren)
                pick = MergeArray(baseValue as JsonArray, localChildren, remoteChildren, idProperty, stamps, keepBothOnClash: true);
            else
                return null;
            if (pick is null)
            {
                if (localValue is not null || remoteValue is not null)
                    return null;
                continue;
            }
            merged[key] = pick.DeepClone();
        }
        return merged;
    }

    /// <summary>The block property with the inline spans. It merges as text.</summary>
    public const string SpansProperty = "spans";

    /// <summary>The block property with the nested blocks. They merge by id.</summary>
    public const string ChildrenProperty = "children";

    /// <summary>Writes JSON again with the object keys in ordinal order. Equal content gives equal text.</summary>
    public static string Canonicalize(string json) => Canonical(JsonNode.Parse(json));

    private static JsonObject MergeFields(
        JsonObject baseObject,
        JsonObject local,
        string localHlc,
        JsonObject remote,
        string remoteHlc,
        HashSet<string>? skip = null)
    {
        var keys = new SortedSet<string>(local.Select(p => p.Key).Concat(remote.Select(p => p.Key)), StringComparer.Ordinal);
        var localWins = Hlc.Compare(localHlc, remoteHlc) > 0;
        var merged = new JsonObject();
        foreach (var key in keys)
        {
            if (skip?.Contains(key) ?? false)
                continue;
            local.TryGetPropertyValue(key, out var localValue);
            remote.TryGetPropertyValue(key, out var remoteValue);
            baseObject.TryGetPropertyValue(key, out var baseValue);
            JsonNode? pick;
            if (JsonNode.DeepEquals(localValue, remoteValue))
                pick = localValue;
            else if (JsonNode.DeepEquals(localValue, baseValue))
                pick = remoteValue;
            else if (JsonNode.DeepEquals(remoteValue, baseValue))
                pick = localValue;
            else
                pick = localWins ? localValue : remoteValue;
            if (pick is not null)
                merged[key] = pick.DeepClone();
        }
        return merged;
    }

    private static List<string> Order(
        IEnumerable<string> included,
        List<string> localOrder,
        List<string> remoteOrder,
        Dictionary<string, string> copyOf)
    {
        var set = new HashSet<string>(included, StringComparer.Ordinal);
        var after = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
        var incoming = set.ToDictionary(id => id, _ => 0, StringComparer.Ordinal);

        void Edge(string from, string to)
        {
            if (from == to || !set.Contains(from) || !set.Contains(to))
                return;
            if (!after.TryGetValue(from, out var targets))
                after[from] = targets = new HashSet<string>(StringComparer.Ordinal);
            if (targets.Add(to))
                incoming[to]++;
        }

        foreach (var order in new[] { localOrder, remoteOrder })
        {
            var present = order.Where(set.Contains).ToList();
            for (var i = 1; i < present.Count; i++)
                Edge(present[i - 1], present[i]);
        }
        foreach (var (copy, original) in copyOf)
            Edge(original, copy);

        var ready = new SortedSet<string>(incoming.Where(p => p.Value == 0).Select(p => p.Key), StringComparer.Ordinal);
        var remaining = new SortedSet<string>(set, StringComparer.Ordinal);
        var result = new List<string>(set.Count);
        while (remaining.Count > 0)
        {
            // A cycle means the two sides reordered the same blocks in opposite ways. Taking the smallest id is the
            // same choice on every device.
            var next = ready.Count > 0 ? ready.Min! : remaining.Min!;
            ready.Remove(next);
            remaining.Remove(next);
            result.Add(next);
            if (!after.TryGetValue(next, out var targets))
                continue;
            foreach (var target in targets)
            {
                if (remaining.Contains(target) && --incoming[target] == 0)
                    ready.Add(target);
            }
        }
        return result;
    }

    private static void Add(Dictionary<string, JsonNode> chosen, string id, JsonNode? block)
    {
        if (block is not null)
            chosen[id] = block;
    }

    /// <summary>
    /// The id of a copy comes from the original id and the content that lost. It never uses a stamp. Merging the same
    /// pair again on any device gives the same copy.
    /// </summary>
    private static string ConflictId(string blockId, JsonNode loser, string idProperty)
    {
        var content = loser.DeepClone().AsObject();
        content.Remove(idProperty);
        content.Remove("conflict");
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes($"{blockId}|{Canonical(content)}"));
        return "conflict-" + Convert.ToHexString(hash, 0, 8).ToLowerInvariant();
    }

    private static Dictionary<string, JsonNode> Index(JsonArray? blocks, string idProperty)
    {
        var index = new Dictionary<string, JsonNode>(StringComparer.Ordinal);
        if (blocks is null)
            return index;
        foreach (var block in blocks)
        {
            if (block is JsonObject obj && obj[idProperty]?.GetValue<string>() is { } id)
                index[id] = obj;
        }
        return index;
    }

    private static List<string> IdsInOrder(JsonArray? blocks, string idProperty)
    {
        var ids = new List<string>();
        if (blocks is null)
            return ids;
        foreach (var block in blocks)
        {
            if (block is JsonObject obj && obj[idProperty]?.GetValue<string>() is { } id)
                ids.Add(id);
        }
        return ids;
    }

    private static JsonObject AsObject(string? json) =>
        json is null ? new JsonObject() : JsonNode.Parse(json) as JsonObject ?? new JsonObject();

    public static string Canonical(JsonNode? node) => Sort(node)?.ToJsonString() ?? "null";

    private static JsonNode? Sort(JsonNode? node)
    {
        switch (node)
        {
            case JsonObject obj:
                var sorted = new JsonObject();
                foreach (var key in obj.Select(p => p.Key).OrderBy(k => k, StringComparer.Ordinal))
                    sorted[key] = Sort(obj[key]);
                return sorted;
            case JsonArray array:
                var items = new JsonArray();
                foreach (var item in array)
                    items.Add(Sort(item));
                return items;
            default:
                return node?.DeepClone();
        }
    }
}
