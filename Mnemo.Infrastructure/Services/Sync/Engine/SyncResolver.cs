using Mnemo.Core.Services.Sync;

namespace Mnemo.Infrastructure.Services.Sync.Engine;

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

        // Live edits merge with each other first. A delete is only weighed against the result, so
        // a delete that sorts between two edits cannot swallow one of them.
        var live = heads.Where(h => !h.Deleted).OrderBy(h => h.Hlc, StringComparer.Ordinal).ToList();
        var newestDelete = heads.Where(h => h.Deleted).Select(h => h.Hlc).DefaultIfEmpty(null).Max(StringComparer.Ordinal);
        if (live.Count == 0)
            return null;

        var body = live[0].Body!;
        var hlc = live[0].Hlc;
        var vv = new Dictionary<string, long>(live[0].Vv);
        for (var i = 1; i < live.Count; i++)
        {
            var next = live[i];
            body = adapter.Merge(new SyncMergeInput(entityId, ChooseBase(heads, vv, next.Vv), body, hlc, next.Body!, next.Hlc));
            hlc = next.Hlc;
            vv = VersionVector.Join(vv, next.Vv);
        }

        // The newer stamp wins, so a later edit revives a deleted entity.
        return newestDelete is not null && Hlc.Compare(newestDelete, hlc) > 0 ? null : body;
    }

    /// <summary>
    /// The merge base is the newest recorded ancestor of both sides. The candidates are the bases
    /// the heads carry, so every device picks the same one.
    /// </summary>
    private static string? ChooseBase(List<SyncRecord> heads, Dictionary<string, long> left, Dictionary<string, long> right)
    {
        Dictionary<string, long>? bestVv = null;
        string? bestBody = null;

        void Consider(Dictionary<string, long>? vv, string? body)
        {
            if (vv is null || body is null || !VersionVector.IsCommonAncestor(vv, left, right))
                return;
            var total = VersionVector.Total(vv);
            if (bestVv is null
                || total > VersionVector.Total(bestVv)
                || (total == VersionVector.Total(bestVv) && string.CompareOrdinal(body, bestBody) > 0))
            {
                bestVv = vv;
                bestBody = body;
            }
        }

        foreach (var head in heads)
        {
            Consider(head.BaseVv, head.BaseBody);
            foreach (var older in head.OlderBases ?? new List<SyncAncestor>())
                Consider(older.Vv, older.Body);
        }
        return bestBody;
    }
}
