using Mnemo.Sync;
using Mnemo.Sync.Codec;
using Mnemo.Sync.Crypto;
using Mnemo.Sync.State;

namespace Mnemo.Sync.Engine;

/// <summary>
/// Snapshots let a device that is far behind start from what other devices hold and skip old changesets. They also
/// let a device delete its old changesets once every device that still syncs has read them.
/// </summary>
/// <remarks>
/// Each snapshot has a small progress object with the same number that holds only the cursors. It shows how far a
/// device got without downloading its whole library.
/// </remarks>
internal sealed partial class SyncRun
{
    private IReadOnlyList<SyncObjectInfo>? _listing;

    private readonly record struct ListedSnapshot(long N, long OwnSeq, long Size);

    /// <summary>
    /// Takes in the newest snapshot of each given device. Its records become pending as if its changesets had been
    /// read and the cursors move up to what it covers. A snapshot that was already taken in or covers nothing new is
    /// not read again.
    /// </summary>
    private async Task JoinFromSnapshotsAsync(IReadOnlyList<string> devices, CancellationToken ct)
    {
        var newest = NewestSnapshots();
        var targets = devices
            .Where(d => newest.TryGetValue(d, out var s) && Useful(d, s))
            .Select(d => (Device: d, Snapshot: newest[d]))
            .ToList();
        if (targets.Count == 0)
            return;
        NoteWork();

        var reads = await ReadSideBySideAsync(
            targets.Select(t => SyncNames.Snapshot(t.Device, t.Snapshot.N, t.Snapshot.OwnSeq)).ToList(),
            ct).ConfigureAwait(false);
        var records = new List<SyncRecord>();
        for (var i = 0; i < targets.Count; i++)
        {
            var (device, listed) = targets[i];
            SyncSnapshot? snapshot;
            try
            {
                snapshot = reads[i] is { } bytes ? Open(bytes, device, listed.N, SyncNames.SnapshotData(_library.LibraryId, device, listed.N)) : null;
            }
            catch (SyncIntegrityException ex)
            {
                // The device of a bad snapshot is set aside like for a bad changeset.
                _state.Quarantined[device] = ex.Message;
                continue;
            }
            if (snapshot is null || snapshot.OwnSeq != listed.OwnSeq)
                continue;
            Peer(device).JoinedN = listed.N;
            records.AddRange(snapshot.Records);
            foreach (var (other, seq) in snapshot.Cursors)
            {
                if (other != _state.DeviceId && !_state.Quarantined.ContainsKey(other))
                    _state.Cursors[other] = Math.Max(_state.Cursors.GetValueOrDefault(other), seq);
            }
            _state.Cursors[device] = Math.Max(_state.Cursors.GetValueOrDefault(device), snapshot.OwnSeq);
        }

        // Several snapshots hold the same entity, mostly in the same version. Only the newest versions of each are
        // kept.
        foreach (var group in records.GroupBy(r => EntityKey(r.Kind, r.EntityId), StringComparer.Ordinal))
        {
            var reduced = SyncResolver.Reduce(group);
            _state.Pending.AddRange(reduced);
            _fetched += reduced.Count;
        }
        await SaveAsync(ct).ConfigureAwait(false);
    }

    private bool Useful(string device, ListedSnapshot snapshot) =>
        !_state.Quarantined.ContainsKey(device)
        && (!_state.Snapshots.Peers.TryGetValue(device, out var peer) || peer.JoinedN != snapshot.N)
        && snapshot.OwnSeq > _state.Cursors.GetValueOrDefault(device);

    /// <summary>
    /// True when there are many unread changesets and the newest snapshots are smaller than them. A device a few days
    /// behind reads its changesets as usual.
    /// </summary>
    private bool WorthJoining(IReadOnlyList<string> devices)
    {
        long unseenCount = 0, unseenBytes = 0;
        foreach (var info in _listing ?? Array.Empty<SyncObjectInfo>())
        {
            if (SyncNames.TryParseChangeset(info.Name, out var device, out var seq)
                && device != _state.DeviceId && !_state.Quarantined.ContainsKey(device)
                && seq > _state.Cursors.GetValueOrDefault(device))
            {
                unseenCount++;
                unseenBytes += info.Size;
            }
        }
        if (unseenCount <= _options.JoinFromSnapshotsAbove)
            return false;
        var newest = NewestSnapshots();
        var snapshotBytes = devices.Where(d => newest.TryGetValue(d, out var s) && Useful(d, s)).Sum(d => newest[d].Size);
        return snapshotBytes > 0 && snapshotBytes < unseenBytes;
    }

    /// <summary>
    /// Writes a snapshot and its progress object once enough changed since the last ones. It waits until nothing is
    /// left to send. The snapshot then covers every changeset this device wrote. The snapshot before it stays and older
    /// ones are deleted.
    /// </summary>
    private async Task WriteSnapshotAsync(CancellationToken ct)
    {
        if (_state.Outbox.Count > 0 || _state.UnsentBlobs.Count > 0 || _state.Applying is not null)
            return;
        var progress = _state.Snapshots;
        var now = _time.GetUtcNow().ToUnixTimeMilliseconds();
        var due = progress.N == 0
            ? _state.Entities.Count > 0
            : progress.Since >= _options.SnapshotEvery
                || (progress.Since > 0 && now - progress.AtMs >= (long)_options.SnapshotMaxAge.TotalMilliseconds);
        if (!due)
            return;

        var own = await _transport.ListAsync(SyncNames.Snapshots(_state.DeviceId), null, ct).ConfigureAwait(false);
        var ownSnapshots = own.Select(i => SyncNames.TryParseSnapshot(i.Name, out _, out var n, out var seq) ? (N: n, OwnSeq: seq, i.Name) : default)
            .Where(s => s.N > 0)
            .ToList();
        var ownProgress = own.Select(i => SyncNames.TryParseProgress(i.Name, out _, out var n) ? (N: n, i.Name) : default)
            .Where(s => s.N > 0)
            .ToList();
        var next = Math.Max(progress.N, ownSnapshots.Select(s => s.N).Concat(ownProgress.Select(s => s.N)).DefaultIfEmpty(0).Max()) + 1;
        var ownSeq = _state.NextSeq - 1;
        var cursors = new Dictionary<string, long>(_state.Cursors, StringComparer.Ordinal);

        progress.AtMs = now;
        progress.Since = 0;
        progress.N = next;
        var records = _state.Entities.Values.SelectMany(e => e.Heads).Concat(_state.Pending).ToList();
        var snapshot = new SyncSnapshot(SyncSnapshot.CurrentFormat, _state.DeviceId, next, cursors, ownSeq, records);
        var sealedBytes = _library.Sealer.Seal(SyncCodec.PackSnapshot(snapshot), SyncNames.SnapshotData(_library.LibraryId, _state.DeviceId, next));
        var written = false;
        if (sealedBytes.Length > _transport.Capabilities.MaxObjectBytes)
        {
            // Too large for one object. The progress object still goes up. Without it the other devices could not
            // delete old changesets. A device far behind reads changesets instead.
            Profile.Add("snapshot.tooLarge", TimeSpan.Zero, sealedBytes.Length);
        }
        // False means an earlier attempt whose reply was lost already wrote this number. The next
        // snapshot takes a number after it.
        else if (await _transport.PutNewAsync(SyncNames.Snapshot(_state.DeviceId, next, ownSeq), sealedBytes, ct).ConfigureAwait(false))
        {
            progress.OwnSeq = ownSeq;
            written = true;
            Profile.Add("snapshot.written", TimeSpan.Zero, sealedBytes.Length);
        }
        var cursorsOnly = snapshot with { Records = new List<SyncRecord>() };
        await _transport.PutNewAsync(
            SyncNames.Progress(_state.DeviceId, next),
            _library.Sealer.Seal(SyncCodec.PackSnapshot(cursorsOnly), SyncNames.ProgressData(_library.LibraryId, _state.DeviceId, next)),
            ct).ConfigureAwait(false);
        await SaveAsync(ct).ConfigureAwait(false);

        var older = ownProgress.Select(p => p.Name).ToList();
        if (written)
            older.AddRange(ownSnapshots.Where(s => s.N < ownSnapshots.Max(o => o.N)).Select(s => s.Name));
        if (older.Count > 0)
            await TryDeleteAsync(older, ct).ConfigureAwait(false);
    }

    /// <summary>
    /// Deletes the oldest changesets of this device. Every other device that still syncs must have read them according
    /// to its newest progress object and the snapshot of this device must cover them. A device that wrote nothing for
    /// a long time no longer counts. One that syncs and has no progress object stops all deletion. The newest
    /// changeset always stays. A copy of this device with an older state can then see that it fell behind.
    /// </summary>
    private async Task CleanupAsync(CancellationToken ct)
    {
        if (_listing is null || _state.Snapshots.OwnSeq == 0)
            return;

        // A device whose clock runs fast may delete too early. A device that is behind then has to read a snapshot but
        // loses no change because only changesets this snapshot covers are deleted.
        var now = _time.GetUtcNow();
        var candidates = _listing
            .Select(i => (i.Name, Own: SyncNames.TryParseChangeset(i.Name, out var device, out var seq) && device == _state.DeviceId, Seq: seq, i.Created))
            .Where(c => c.Own && c.Seq <= _state.Snapshots.OwnSeq && c.Seq < _state.NextSeq - 1
                && c.Created is { } created && now - created >= _options.KeepChangesetsFor)
            .OrderBy(c => c.Seq)
            .ToList();
        if (candidates.Count == 0)
            return;

        var lastWrite = new Dictionary<string, DateTimeOffset?>(StringComparer.Ordinal);
        foreach (var info in _listing)
        {
            if (SyncNames.DeviceOf(info.Name) is not { } device || device == _state.DeviceId)
                continue;
            var seen = lastWrite.TryGetValue(device, out var before);
            lastWrite[device] = info.Created is null || (seen && before is null) ? null : Max(before, info.Created);
        }
        var active = lastWrite
            .Where(w => w.Value is null || now - w.Value.Value < _options.QuietDeviceAfter)
            .Select(w => w.Key)
            .ToList();

        var progressObjects = NewestProgress();
        if (active.Any(d => !progressObjects.ContainsKey(d)))
            return;
        var stale = active.Where(d => Peer(d).N != progressObjects[d]).ToList();
        if (stale.Count > 0)
        {
            try
            {
                var reads = await ReadSideBySideAsync(stale.Select(d => SyncNames.Progress(d, progressObjects[d])).ToList(), ct).ConfigureAwait(false);
                for (var i = 0; i < stale.Count; i++)
                {
                    var number = progressObjects[stale[i]];
                    if (reads[i] is not { } bytes || Open(bytes, stale[i], number, SyncNames.ProgressData(_library.LibraryId, stale[i], number)) is not { } report)
                        return;
                    var peer = Peer(stale[i]);
                    peer.N = report.N;
                    peer.CursorOfThisDevice = report.Cursors.GetValueOrDefault(_state.DeviceId);
                }
            }
            catch (Exception ex) when (ex is SyncTransportException or SyncIntegrityException)
            {
                // A failed cleanup must not fail the run. With an unreadable progress object nothing is deleted. The
                // changesets of that device are read separately.
                Profile.Add("cleanup.unread", TimeSpan.Zero);
                return;
            }
            await SaveAsync(ct).ConfigureAwait(false);
        }

        var keep = active.Select(d => Peer(d).CursorOfThisDevice ?? 0).DefaultIfEmpty(long.MaxValue).Min();
        var doomed = candidates.Where(c => c.Seq <= keep).Take(_options.MaxDeletesPerRun).Select(c => c.Name).ToList();
        if (doomed.Count > 0)
            await TryDeleteAsync(doomed, ct).ConfigureAwait(false);
    }

    /// <summary>Cleanup is never worth failing a run over. What is left is deleted on a later run.</summary>
    private async Task TryDeleteAsync(IReadOnlyList<string> names, CancellationToken ct)
    {
        try
        {
            await _transport.DeleteManyAsync(names, ct).ConfigureAwait(false);
            Profile.Add("cleanup.deleted", TimeSpan.Zero, names.Count);
        }
        catch (SyncTransportException)
        {
            Profile.Add("cleanup.failed", TimeSpan.Zero);
        }
    }

    /// <summary>Reads objects side by side. One that is gone comes back null.</summary>
    private async Task<byte[]?[]> ReadSideBySideAsync(List<string> names, CancellationToken ct)
    {
        var window = Math.Max(1, _transport.Capabilities.MaxParallelReads);
        var bytes = new byte[]?[names.Count];
        for (var start = 0; start < names.Count; start += window)
        {
            var batch = Enumerable.Range(start, Math.Min(window, names.Count - start)).ToList();
            var read = await Task.WhenAll(batch.Select(i => TryGetAsync(names[i], ct))).ConfigureAwait(false);
            for (var k = 0; k < batch.Count; k++)
                bytes[batch[k]] = read[k];
        }
        return bytes;
    }

    /// <summary>Returns null for a snapshot in a format this version does not know.</summary>
    private SyncSnapshot? Open(byte[] bytes, string device, long n, string associatedData)
    {
        var snapshot = SyncCodec.UnpackSnapshot(_library.Sealer.Open(bytes, associatedData));
        if (snapshot is not null && (snapshot.DeviceId != device || snapshot.N != n))
            throw new SyncIntegrityException("A snapshot does not belong to the slot it was found in.");
        return snapshot;
    }

    private PeerSnapshot Peer(string device)
    {
        if (!_state.Snapshots.Peers.TryGetValue(device, out var peer))
            _state.Snapshots.Peers[device] = peer = new PeerSnapshot();
        return peer;
    }

    private static DateTimeOffset? Max(DateTimeOffset? a, DateTimeOffset? b) =>
        a is null ? b : b is null ? a : a > b ? a : b;

    /// <summary>The newest snapshot of each other device in the listing of this run.</summary>
    private Dictionary<string, ListedSnapshot> NewestSnapshots()
    {
        var newest = new Dictionary<string, ListedSnapshot>(StringComparer.Ordinal);
        foreach (var info in _listing ?? Array.Empty<SyncObjectInfo>())
        {
            if (SyncNames.TryParseSnapshot(info.Name, out var device, out var n, out var ownSeq) && device != _state.DeviceId
                && (!newest.TryGetValue(device, out var known) || known.N < n))
                newest[device] = new ListedSnapshot(n, ownSeq, info.Size);
        }
        return newest;
    }

    /// <summary>The number of the newest progress object of each other device in the listing of this run.</summary>
    private Dictionary<string, long> NewestProgress()
    {
        var newest = new Dictionary<string, long>(StringComparer.Ordinal);
        foreach (var info in _listing ?? Array.Empty<SyncObjectInfo>())
        {
            if (SyncNames.TryParseProgress(info.Name, out var device, out var n) && device != _state.DeviceId)
                newest[device] = Math.Max(newest.GetValueOrDefault(device), n);
        }
        return newest;
    }
}
