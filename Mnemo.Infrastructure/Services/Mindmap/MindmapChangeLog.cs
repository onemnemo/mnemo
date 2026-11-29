using System.Collections.Generic;

namespace Mnemo.Infrastructure.Services.Mindmap;

/// <summary>
/// The in-memory record of recent revisions is never persisted. It backs the rebase of stale-revision batches.
/// </summary>
internal sealed class MindmapChangeLog
{
    /// <summary>Revisions retained per map. Older entries fall out of the window and force a conflict.</summary>
    private const int WindowPerMap = 128;

    private readonly object _gate = new();
    private readonly Dictionary<string, LinkedList<Entry>> _byMap = new();

    private readonly record struct Entry(long Revision, IReadOnlySet<string> TouchedIds);

    public void Record(string mapId, long revision, IReadOnlySet<string> touchedIds)
    {
        lock (_gate)
        {
            if (!_byMap.TryGetValue(mapId, out var list))
            {
                list = new LinkedList<Entry>();
                _byMap[mapId] = list;
            }

            list.AddLast(new Entry(revision, touchedIds));
            while (list.Count > WindowPerMap)
                list.RemoveFirst();
        }
    }

    /// <summary>
    /// Null when the window cannot cover that range so the caller must treat the batch as a conflict
    /// because non-contention cannot be proven.
    /// </summary>
    public IReadOnlySet<string>? TouchedSince(string mapId, long sinceRevision)
    {
        lock (_gate)
        {
            if (!_byMap.TryGetValue(mapId, out var list) || list.Count == 0)
                return null;

            // Entries are contiguous because every commit records one. A gap above sinceRevision means
            // the history is missing so the batch cannot be proven not to contend.
            if (list.First!.Value.Revision > sinceRevision + 1)
                return null;

            var union = new HashSet<string>();
            foreach (var entry in list)
            {
                if (entry.Revision > sinceRevision)
                    union.UnionWith(entry.TouchedIds);
            }

            return union;
        }
    }

    public void Forget(string mapId)
    {
        lock (_gate)
        {
            _byMap.Remove(mapId);
        }
    }
}
