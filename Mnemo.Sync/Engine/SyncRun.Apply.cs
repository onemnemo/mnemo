using Mnemo.Sync;
using Mnemo.Sync.State;

namespace Mnemo.Sync.Engine;

internal sealed partial class SyncRun
{
    private async Task ApplyPendingAsync(CancellationToken ct)
    {
        // Parents before children to never try a card before its deck. Deletes run last in the delete order of each
        // kind.
        var ordered = _state.Pending
            .OrderBy(r => r.Deleted ? 1 : 0)
            .ThenBy(r => _adapters.TryGetValue(r.Kind, out var a) ? (r.Deleted ? a.DeleteTier : a.Tier) : int.MaxValue)
            .ThenBy(r => r.Hlc, StringComparer.Ordinal)
            .ToList();
        if (ordered.Count > 0)
            NoteWork();

        // A record that stays pending is marked as applying in the saved state. The marker has to be cleared there
        // too.
        var markerLeft = false;
        foreach (var record in ordered)
        {
            if (!_adapters.TryGetValue(record.Kind, out var adapter) || record.SchemaVersion > adapter.SchemaVersion)
                continue;

            bool done;
            try
            {
                done = await ProcessAsync(adapter, record, ct).ConfigureAwait(false);
            }
            catch (Exception ex) when (ex is not OperationCanceledException and not SyncPausedException)
            {
                // One record that cannot be applied must not hold back every other one. It stays
                // pending and is tried again on the next run.
                _state.Applying = null;
                _state.ApplyingHash = null;
                _failures.Add(new SyncApplyFailure(record.Kind, record.EntityId, ex.GetType().Name));
                markerLeft = true;
                continue;
            }

            if (done)
            {
                _state.Pending.Remove(record);
                _clock.Observe(record.Hlc);
                await SaveAsync(ct).ConfigureAwait(false);
                markerLeft = false;
            }
            else
            {
                markerLeft = true;
            }
        }
        if (markerLeft)
            await SaveAsync(ct).ConfigureAwait(false);
    }

    /// <summary>Returns true when the record is dealt with and can leave the pending list.</summary>
    private async Task<bool> ProcessAsync(ISyncEntityAdapter adapter, SyncRecord record, CancellationToken ct)
    {
        var key = EntityKey(record.Kind, record.EntityId);
        _state.Entities.TryGetValue(key, out var state);
        state ??= new EntityState { Kind = record.Kind, Id = record.EntityId, Deleted = true };

        // A record that an existing head already contains adds nothing.
        if (state.Heads.Any(h => VersionVector.Compare(record.Vv, h.Vv) is VersionOrder.Equal or VersionOrder.Before))
            return true;

        var heads = state.Heads
            .Where(h => VersionVector.Compare(h.Vv, record.Vv) != VersionOrder.Before)
            .Append(record)
            .ToList();
        var resolved = SyncResolver.Resolve(adapter, record.EntityId, heads);

        var stored = state.Body;
        var corrected = false;
        if (resolved != state.Body)
        {
            if (resolved is null && state.Deleted)
            {
                stored = null;
            }
            else
            {
                // The marker is saved before the write so the next run can tell when a crash came after it.
                _state.Applying = key;
                _state.ApplyingHash = HashOf(resolved);
                await SaveAsync(ct).ConfigureAwait(false);
                var applied = await adapter.ApplyAsync(record.EntityId, resolved, state.Deleted ? null : state.Body, ct).ConfigureAwait(false);
                if (applied.Status != SyncApplyStatus.Applied)
                {
                    // The local copy changed since the scan. The next run reads it in every kind of scan.
                    if (applied.Status == SyncApplyStatus.Stale)
                        _state.RescanIds.Add(key);
                    _state.Applying = null;
                    _state.ApplyingHash = null;
                    return false;
                }
                stored = applied.StoredBody;
                corrected = applied.Corrected && stored != resolved;
                NoteWantedBlobs(stored);
                NoteApplied(record.Kind, record.EntityId);
            }
            _applied++;
        }

        if (heads.Count > 1)
            _merged++;
        state.Heads = heads;
        state.Body = stored;
        state.Deleted = stored is null;
        state.Hash = HashOf(stored);
        if (corrected)
        {
            // The state records the resolved body. The next scan then finds the stored one as a local edit.
            state.Body = resolved;
            state.Deleted = resolved is null;
            state.Hash = HashOf(resolved);
            _state.RescanIds.Add(key);
        }
        _state.Entities[key] = state;
        _state.DirtyEntities.Add(key);
        _state.Applying = null;
        _state.ApplyingHash = null;
        return true;
    }
}
