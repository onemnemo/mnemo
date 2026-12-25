using Mnemo.Sync;
using Mnemo.Sync.State;

namespace Mnemo.Sync.Engine;

internal sealed partial class SyncRun
{
    /// <summary>
    /// Finds local edits by comparing what each adapter holds with what the state last recorded. While <paramref
    /// name="joining"/> an entity that is also in the cloud is sent as the oldest version. The value in the cloud
    /// then wins every field that differs.
    /// </summary>
    private async Task<List<SyncRecord>> ScanAsync(bool joining, SyncScan scan, CancellationToken ct)
    {
        var remoteKeys = joining
            ? _state.Pending.Select(r => EntityKey(r.Kind, r.EntityId)).ToHashSet(StringComparer.Ordinal)
            : new HashSet<string>(StringComparer.Ordinal);

        var found = new List<(ISyncEntityAdapter Adapter, SyncEntity Entity)>();
        var missing = new List<(ISyncEntityAdapter Adapter, EntityState State)>();
        foreach (var adapter in _adapters.Values)
        {
            var rescan = RescanFor(adapter.Kind);
            if (!scan.Includes(adapter.Kind) && rescan.Count == 0)
                continue;

            // A partial read only covers the ids it was asked for. Only those can be gone.
            IReadOnlySet<string>? ids = null;
            if (adapter is ISyncPartialScanAdapter)
            {
                if (!scan.Includes(adapter.Kind))
                    ids = rescan;
                else if (scan.IdsFor(adapter.Kind) is { } hinted)
                    ids = hinted.Concat(rescan).ToHashSet(StringComparer.Ordinal);
            }
            foreach (var id in rescan)
                _state.RescanIds.Remove(EntityKey(adapter.Kind, id));

            var entities = await Profile.TimeAsync(
                ids is not null ? "scan." + adapter.Kind + ".ids" : "scan." + adapter.Kind,
                () => ids is not null
                    ? ((ISyncPartialScanAdapter)adapter).ScanAsync(ids, LastKnownBodies(adapter.Kind, ids), ct)
                    : adapter.ScanAsync(ct)).ConfigureAwait(false);
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var entity in entities)
            {
                seen.Add(entity.Id);
                _state.Entities.TryGetValue(EntityKey(adapter.Kind, entity.Id), out var known);
                if (known is null || known.Deleted || known.Hash != HashOf(entity.Body))
                    found.Add((adapter, entity));
            }

            // The deletes are compared with every live entity of the kind, also after a partial read.
            var live = _state.Entities.Values.Where(s => s.Kind == adapter.Kind && !s.Deleted).ToList();
            var gone = live.Where(s => (ids is null || ids.Contains(s.Id)) && !seen.Contains(s.Id)).ToList();
            var direct = gone.Count(g => adapter.CountsAsDirectDelete(g.Id, g.Body));
            if (direct > (_confirmedDeletes?.GetValueOrDefault(adapter.Kind) ?? 0)
                && direct > _options.BulkDeleteMinimum
                && direct > live.Count * _options.BulkDeleteFraction)
            {
                throw new SyncPausedException(
                    SyncPauseReason.BulkDelete,
                    $"{direct} of {live.Count} {adapter.Kind} items are gone at once.")
                {
                    Kind = adapter.Kind,
                    Count = direct,
                    Total = live.Count,
                };
            }
            missing.AddRange(gone.Select(g => (adapter, g)));
        }

        var records = new List<SyncRecord>();
        foreach (var (adapter, entity) in found)
            records.Add(Emit(adapter, entity.Id, entity.Body, joining && remoteKeys.Contains(EntityKey(adapter.Kind, entity.Id))));
        foreach (var (adapter, gone) in missing)
            records.Add(Emit(adapter, gone.Id, null, false));
        return records;
    }

    private Dictionary<string, string> LastKnownBodies(string kind, IReadOnlySet<string> ids)
    {
        var bodies = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var id in ids)
        {
            if (_state.Entities.TryGetValue(EntityKey(kind, id), out var known) && !known.Deleted && known.Body is { } body)
                bodies[id] = body;
        }
        return bodies;
    }

    private HashSet<string> RescanFor(string kind)
    {
        var prefix = kind + "/";
        return _state.RescanIds
            .Where(k => k.StartsWith(prefix, StringComparison.Ordinal))
            .Select(k => k[prefix.Length..])
            .ToHashSet(StringComparer.Ordinal);
    }

    /// <summary>How many ancestors beyond its base a record carries for later merges.</summary>
    internal const int MaxOlderBases = 4;

    /// <summary>
    /// Records a local edit. The new record descends from every head this device holds and replaces them all. Its
    /// merge base is the value the edit started from.
    /// </summary>
    private SyncRecord Emit(ISyncEntityAdapter adapter, string id, string? body, bool oldest)
    {
        var key = EntityKey(adapter.Kind, id);
        _state.Entities.TryGetValue(key, out var state);
        state ??= new EntityState { Kind = adapter.Kind, Id = id };

        var known = new Dictionary<string, long>(StringComparer.Ordinal);
        foreach (var head in state.Heads)
            known = VersionVector.Join(known, head.Vv);
        var newest = state.Heads.OrderByDescending(h => h.Hlc, StringComparer.Ordinal).FirstOrDefault();
        var older = new List<SyncAncestor>();
        // The heads this edit replaces are its ancestors too. After a merge they are what the other devices last sent.
        // A later merge finds its closest base there.
        foreach (var head in state.Heads.OrderByDescending(h => h.Hlc, StringComparer.Ordinal))
        {
            if (state.Heads.Count > 1 && head.Body is not null)
                older.Add(new SyncAncestor(head.Vv, head.Body));
        }
        if (newest?.BaseVv is not null && newest.BaseBody is not null)
            older.Add(new SyncAncestor(newest.BaseVv, newest.BaseBody));
        older.AddRange(newest?.OlderBases ?? new List<SyncAncestor>());
        older = older.DistinctBy(o => string.Join(",", o.Vv.OrderBy(v => v.Key, StringComparer.Ordinal).Select(v => v.Key + ":" + v.Value))).ToList();

        var record = new SyncRecord(
            adapter.Kind,
            id,
            oldest ? Hlc.Format(0, 0, _state.DeviceId) : _clock.Next(),
            VersionVector.Increment(known, _state.DeviceId),
            adapter.SchemaVersion,
            body is null,
            body,
            known.Count > 0 && state.Body is not null ? known : null,
            state.Body,
            older.Take(MaxOlderBases).ToList());
        state.Heads = new List<SyncRecord> { record };
        state.Body = body;
        state.Deleted = body is null;
        state.Hash = HashOf(body);
        _state.Entities[key] = state;
        _state.DirtyEntities.Add(key);
        _emitted++;
        return record;
    }
}
