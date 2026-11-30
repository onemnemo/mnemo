using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using Mnemo.Sync;

namespace Mnemo.Sync.Merge;

/// <summary>
/// Three-way merges of JSON entity bodies. Every function here gives the same result when the
/// local and remote sides are swapped, because the only tie-break is the stamp each side carries.
/// </summary>
public static class JsonMerge
{
    /// <summary>
    /// Merges two objects field by field. A field changed on one side takes that side, a field
    /// changed the same way on both stays, and a field changed differently takes the newer stamp.
    /// </summary>
    public static string MergeObject(string? baseJson, string localJson, string localHlc, string remoteJson, string remoteHlc)
    {
        var merged = MergeFields(AsObject(baseJson), AsObject(localJson), localHlc, AsObject(remoteJson), remoteHlc, skip: null);
        return Canonical(merged);
    }

    /// <summary>
    /// Merges a document made of plain fields plus an array of blocks that each have an id. Blocks
    /// merge by id, so edits to different blocks never conflict. A block edited differently on both
    /// sides merges field by field, with its <c>spans</c> text merged word by word. When both sides
    /// changed the same thing the block is kept twice: the newer stamp keeps the id and the other
    /// becomes a flagged copy with an id derived from the original id and the copied content, so
    /// every device derives the same copy.
    /// An edit beats a delete.
    /// </summary>
    public static string MergeBlockDocument(
        string? baseJson,
        string localJson,
        string localHlc,
        string remoteJson,
        string remoteHlc,
        string blocksProperty = "blocks",
        string idProperty = "id",
        IReadOnlyList<string>? olderBases = null) =>
        Canonical(MergeKeyedDocument(
            AsObject(baseJson), AsObject(localJson), localHlc, AsObject(remoteJson), remoteHlc,
            new[] { new KeyedArray(blocksProperty, idProperty) }, keepBothOnClash: true, olderBases));

    /// <summary>An array of objects that are told apart by one id property.</summary>
    public readonly record struct KeyedArray(string Property, string IdProperty);

    /// <summary>
    /// Merges an object whose listed properties are arrays of id-keyed objects, such as the elements
    /// and edges of a mind map. Items merge by id. With <paramref name="keepBothOnClash"/> false an
    /// item changed differently on both sides takes the newer stamp, which suits items whose ids are
    /// validated elsewhere and cannot carry a copy. An edit beats a delete either way.
    /// <paramref name="olderBases"/> are older common ancestors, newest first. An item one side still
    /// holds as it was in one of them is unchanged on that side, so the other side's version wins whole.
    /// </summary>
    public static JsonObject MergeKeyedDocument(
        JsonObject b,
        JsonObject l,
        string localHlc,
        JsonObject r,
        string remoteHlc,
        IReadOnlyList<KeyedArray> arrays,
        bool keepBothOnClash,
        IReadOnlyList<string>? olderBases = null)
    {
        var older = (olderBases ?? Array.Empty<string>()).Select(AsObject).ToList();
        var result = MergeFields(b, l, localHlc, r, remoteHlc, skip: null, skipMany: arrays.Select(a => a.Property).ToHashSet(StringComparer.Ordinal));
        var stamps = Hlc.Compare(localHlc, remoteHlc);

        foreach (var (blocksProperty, idProperty) in arrays)
        {
            if (l[blocksProperty] is null && r[blocksProperty] is null
                && Index(b[blocksProperty] as JsonArray, idProperty).Count == 0)
                continue;
            var history = new List<Dictionary<string, JsonNode>> { Index(b[blocksProperty] as JsonArray, idProperty) };
            history.AddRange(older.Select(o => Index(o[blocksProperty] as JsonArray, idProperty)));
            result[blocksProperty] = MergeArray(
                b[blocksProperty] as JsonArray, l[blocksProperty] as JsonArray, r[blocksProperty] as JsonArray,
                idProperty, stamps, keepBothOnClash, history);
        }
        return result;
    }

    private static JsonArray MergeArray(
        JsonArray? b, JsonArray? l, JsonArray? r, string idProperty, int stamps, bool keepBothOnClash,
        List<Dictionary<string, JsonNode>>? history = null)
    {
        var localWins = stamps > 0;
        var baseBlocks = Index(b, idProperty);
        var localBlocks = Index(l, idProperty);
        var remoteBlocks = Index(r, idProperty);

        var chosen = new Dictionary<string, JsonNode>(StringComparer.Ordinal);
        var copyOf = new Dictionary<string, string>(StringComparer.Ordinal);
        var ids = new SortedSet<string>(localBlocks.Keys.Concat(remoteBlocks.Keys), StringComparer.Ordinal);
        foreach (var id in ids)
        {
            localBlocks.TryGetValue(id, out var lb);
            remoteBlocks.TryGetValue(id, out var rb);
            baseBlocks.TryGetValue(id, out var bb);

            if (JsonNode.DeepEquals(lb, rb))
            {
                Add(chosen, id, lb);
            }
            else if (JsonNode.DeepEquals(lb, bb))
            {
                Add(chosen, id, rb);
            }
            else if (JsonNode.DeepEquals(rb, bb))
            {
                Add(chosen, id, lb);
            }
            else if (lb is null || rb is null)
            {
                Add(chosen, id, lb ?? rb);
            }
            else if (Stale(history, id, lb, rb) is { } stale)
            {
                Add(chosen, id, stale == 0 ? rb : lb);
            }
            else if (!keepBothOnClash)
            {
                Add(chosen, id, localWins ? lb : rb);
            }
            else if (TryMergeBlock(bb as JsonObject, (JsonObject)lb, (JsonObject)rb, idProperty, stamps) is { } joined)
            {
                Add(chosen, id, joined);
            }
            else
            {
                var winner = localWins ? lb : rb;
                var loser = localWins ? rb : lb;
                var copyId = ConflictId(id, loser, idProperty);
                var copy = loser.DeepClone().AsObject();
                copy[idProperty] = copyId;
                copy["conflict"] = true;
                Add(chosen, id, winner);
                chosen[copyId] = copy;
                copyOf[copyId] = id;
            }
        }

        var order = Order(chosen.Keys, IdsInOrder(l, idProperty), IdsInOrder(r, idProperty), copyOf);
        var array = new JsonArray();
        foreach (var id in order)
            array.Add(chosen[id].DeepClone());
        return array;
    }

    /// <summary>
    /// Which side still holds an item as some common ancestor had it: 0 for local, 1 for remote, null
    /// when neither does. When both do, the side that matches the older ancestor is the stale one, so
    /// the answer does not depend on which side is called local.
    /// </summary>
    private static int? Stale(List<Dictionary<string, JsonNode>>? history, string id, JsonNode lb, JsonNode rb)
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
        var local = Age(lb);
        var remote = Age(rb);
        if (local < 0 && remote < 0)
            return null;
        if (remote < 0 || (local >= 0 && local > remote))
            return 0;
        return 1;
    }

    /// <summary>
    /// Joins two different edits of one block when they do not touch the same thing: other fields
    /// merge as a whole, the text in <see cref="SpansProperty"/> merges word by word and
    /// nested blocks in <see cref="ChildrenProperty"/> merge by id. Null when the edits clash.
    /// </summary>
    private static JsonObject? TryMergeBlock(JsonObject? b, JsonObject l, JsonObject r, string idProperty, int stamps)
    {
        if (b is null)
            return null;
        var keys = new SortedSet<string>(l.Select(p => p.Key).Concat(r.Select(p => p.Key)), StringComparer.Ordinal);
        var merged = new JsonObject();
        foreach (var key in keys)
        {
            l.TryGetPropertyValue(key, out var lv);
            r.TryGetPropertyValue(key, out var rv);
            b.TryGetPropertyValue(key, out var bv);
            JsonNode? pick;
            if (JsonNode.DeepEquals(lv, rv))
                pick = lv;
            else if (JsonNode.DeepEquals(lv, bv))
                pick = rv;
            else if (JsonNode.DeepEquals(rv, bv))
                pick = lv;
            else if (key == SpansProperty && bv is JsonArray bs && lv is JsonArray ls && rv is JsonArray rs)
                pick = SpanMerge.TryMerge(bs, ls, rs, stamps);
            else if (key == ChildrenProperty && lv is JsonArray lc && rv is JsonArray rc)
                pick = MergeArray(bv as JsonArray, lc, rc, idProperty, stamps, keepBothOnClash: true);
            else
                return null;
            if (pick is null)
            {
                if (lv is not null || rv is not null)
                    return null;
                continue;
            }
            merged[key] = pick.DeepClone();
        }
        return merged;
    }

    /// <summary>The block property that holds a run of inline spans, merged as text.</summary>
    public const string SpansProperty = "spans";

    /// <summary>The block property that holds nested blocks, merged by id.</summary>
    public const string ChildrenProperty = "children";

    /// <summary>Re-serializes JSON with object keys in ordinal order, so equal content gives equal text.</summary>
    public static string Canonicalize(string json) => Canonical(JsonNode.Parse(json));

    private static JsonObject MergeFields(
        JsonObject b,
        JsonObject l,
        string localHlc,
        JsonObject r,
        string remoteHlc,
        string? skip,
        HashSet<string>? skipMany = null)
    {
        var keys = new SortedSet<string>(l.Select(p => p.Key).Concat(r.Select(p => p.Key)), StringComparer.Ordinal);
        var localWins = Hlc.Compare(localHlc, remoteHlc) > 0;
        var merged = new JsonObject();
        foreach (var key in keys)
        {
            if (key == skip || (skipMany?.Contains(key) ?? false))
                continue;
            l.TryGetPropertyValue(key, out var lv);
            r.TryGetPropertyValue(key, out var rv);
            b.TryGetPropertyValue(key, out var bv);
            JsonNode? pick;
            if (JsonNode.DeepEquals(lv, rv))
                pick = lv;
            else if (JsonNode.DeepEquals(lv, bv))
                pick = rv;
            else if (JsonNode.DeepEquals(rv, bv))
                pick = lv;
            else
                pick = localWins ? lv : rv;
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
            // A cycle means the two sides reordered the same blocks in opposite ways. The smallest
            // remaining id breaks it, which is the same choice on every device.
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
    /// The copy's id comes from the original id and the losing content, never from a stamp, so
    /// merging the same pair again, on any device, produces the same copy instead of another one.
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
