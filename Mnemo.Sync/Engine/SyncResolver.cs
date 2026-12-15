using Mnemo.Sync;

namespace Mnemo.Sync.Engine;

/// <summary>
/// Works out the value of an entity from the records that are its heads. The result depends only on those records.
/// Two devices with the same records hold the same value.
/// </summary>
internal static class SyncResolver
{
    /// <summary>The records that no other record in the set contains. A duplicate version counts once.</summary>
    public static List<SyncRecord> Reduce(IEnumerable<SyncRecord> records)
    {
        var all = records.ToList();
        var kept = new List<SyncRecord>();
        foreach (var record in all)
        {
            var dominated = all.Any(other =>
                !ReferenceEquals(other, record)
                && VersionVector.Compare(record.Vv, other.Vv) is VersionOrder.Before);
            var duplicate = kept.Any(k => VersionVector.Compare(record.Vv, k.Vv) == VersionOrder.Equal);
            if (!dominated && !duplicate)
                kept.Add(record);
        }
        return kept;
    }

    public static string? Resolve(ISyncEntityAdapter adapter, string entityId, List<SyncRecord> heads)
    {
        if (heads.Count == 1)
            return heads[0].Body;

        // Heads never contain one another. A delete among them was therefore made without seeing the live edits. The
        // edits win whatever the stamps say. A delete never removes text it did not see.
        var live = heads.Where(h => !h.Deleted).OrderBy(h => h.Hlc, StringComparer.Ordinal).ToList();
        if (live.Count == 0)
            return null;

        var body = live[0].Body!;
        var hlc = live[0].Hlc;
        var vv = new Dictionary<string, long>(live[0].Vv);
        for (var i = 1; i < live.Count; i++)
        {
            var next = live[i];
            var bases = CommonBases(heads, vv, next.Vv);
            body = adapter.Merge(new SyncMergeInput(entityId, bases.FirstOrDefault(), body, hlc, next.Body!, next.Hlc)
            {
                OlderBaseBodies = bases.Skip(1).ToList(),
            });
            hlc = next.Hlc;
            vv = VersionVector.Join(vv, next.Vv);
        }
        return body;
    }

    /// <summary>
    /// The recorded common ancestors of both sides. The first is the merge base, the newest of them. The others come
    /// from a criss-cross history and are not contained in the base. An ancestor of the base is left out. A side that
    /// matches one went back to it and that is an edit. The candidates come from the heads. Every device finds the same
    /// ones in the same order.
    /// </summary>
    private static List<string> CommonBases(List<SyncRecord> heads, Dictionary<string, long> left, Dictionary<string, long> right)
    {
        var found = new List<(Dictionary<string, long> Vv, string Body)>();

        void Consider(Dictionary<string, long>? vv, string? body)
        {
            if (vv is null || body is null || !VersionVector.IsCommonAncestor(vv, left, right))
                return;
            found.Add((vv, body));
        }

        foreach (var head in heads)
        {
            Consider(head.BaseVv, head.BaseBody);
            foreach (var older in head.OlderBases ?? new List<SyncAncestor>())
                Consider(older.Vv, older.Body);
        }
        var ordered = found
            .OrderByDescending(f => VersionVector.Total(f.Vv))
            .ThenByDescending(f => f.Body, StringComparer.Ordinal)
            .ToList();
        if (ordered.Count == 0)
            return new List<string>();
        var chosen = ordered[0];
        var result = new List<string> { chosen.Body };
        foreach (var candidate in ordered.Skip(1))
        {
            if (VersionVector.Compare(candidate.Vv, chosen.Vv) is VersionOrder.Before or VersionOrder.Equal)
                continue;
            if (!result.Contains(candidate.Body, StringComparer.Ordinal))
                result.Add(candidate.Body);
        }
        return result;
    }
}
