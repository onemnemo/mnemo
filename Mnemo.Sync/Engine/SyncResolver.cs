using Mnemo.Sync;

namespace Mnemo.Sync.Engine;

/// <summary>
/// Works out an entity's value from the set of records that are its heads. Everything here depends
/// only on the records, never on what a device happens to remember, so two devices holding the
/// same records hold the same value.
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

        // Heads never contain one another, so a delete among them was made without seeing the
        // live edits. The edits win whatever the stamps say: a delete never removes words it did
        // not see.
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
    /// The recorded ancestors of both sides. The first is the merge base, the newest of them. The rest
    /// are only those the base does not contain: common ancestors from a criss-cross history. An ancestor
    /// of the base itself is left out, because a side that matches it reverted to it, and that revert is
    /// an edit. The candidates are the bases the heads carry, so every device finds the same ones in the
    /// same order.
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
