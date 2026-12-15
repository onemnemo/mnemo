using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using Mnemo.Core.Services.Sync;

namespace Mnemo.Infrastructure.Services.Sync.Merge;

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
    /// sides is kept twice: the newer stamp keeps the id and the other becomes a flagged copy with
    /// an id derived from the original id and the copied content, so every device derives the same copy.
    /// An edit beats a delete.
    /// </summary>
    public static string MergeBlockDocument(
        string? baseJson,
        string localJson,
        string localHlc,
        string remoteJson,
        string remoteHlc,
        string blocksProperty = "blocks",
        string idProperty = "id")
    {
        var b = AsObject(baseJson);
        var l = AsObject(localJson);
        var r = AsObject(remoteJson);
        var result = MergeFields(b, l, localHlc, r, remoteHlc, skip: blocksProperty);

        var baseBlocks = Index(b, blocksProperty, idProperty);
        var localBlocks = Index(l, blocksProperty, idProperty);
        var remoteBlocks = Index(r, blocksProperty, idProperty);
        var localWins = Hlc.Compare(localHlc, remoteHlc) > 0;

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

        var order = Order(
            chosen.Keys,
            IdsInOrder(l, blocksProperty, idProperty),
            IdsInOrder(r, blocksProperty, idProperty),
            copyOf);
        var array = new JsonArray();
        foreach (var id in order)
            array.Add(chosen[id].DeepClone());
        result[blocksProperty] = array;
        return Canonical(result);
    }

    /// <summary>Re-serializes JSON with object keys in ordinal order, so equal content gives equal text.</summary>
    public static string Canonicalize(string json) => Canonical(JsonNode.Parse(json));

    private static JsonObject MergeFields(
        JsonObject b,
        JsonObject l,
        string localHlc,
        JsonObject r,
        string remoteHlc,
        string? skip)
    {
        var keys = new SortedSet<string>(l.Select(p => p.Key).Concat(r.Select(p => p.Key)), StringComparer.Ordinal);
        var localWins = Hlc.Compare(localHlc, remoteHlc) > 0;
        var merged = new JsonObject();
        foreach (var key in keys)
        {
            if (key == skip)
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

    private static Dictionary<string, JsonNode> Index(JsonObject document, string blocksProperty, string idProperty)
    {
        var index = new Dictionary<string, JsonNode>(StringComparer.Ordinal);
        if (document[blocksProperty] is not JsonArray blocks)
            return index;
        foreach (var block in blocks)
        {
            if (block is JsonObject obj && obj[idProperty]?.GetValue<string>() is { } id)
                index[id] = obj;
        }
        return index;
    }

    private static List<string> IdsInOrder(JsonObject document, string blocksProperty, string idProperty)
    {
        var ids = new List<string>();
        if (document[blocksProperty] is not JsonArray blocks)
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

    private static string Canonical(JsonNode? node) => Sort(node)?.ToJsonString() ?? "null";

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
