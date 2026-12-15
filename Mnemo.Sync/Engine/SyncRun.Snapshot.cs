using System.Globalization;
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

        var reads = await ReadSealedAsync(
            targets.Select(t => (t.Device, t.Snapshot.N, SnapshotName(t.Device, t.Snapshot.N, t.Snapshot.OwnSeq), "ss")).ToList(),
            ct).ConfigureAwait(false);
        var records = new List<SyncRecord>();
        for (var i = 0; i < targets.Count; i++)
        {
            var (device, listed) = targets[i];
            SyncSnapshot? snapshot;
            try
            {
                snapshot = reads[i] is { } bytes ? Open(bytes, device, listed.N, "ss") : null;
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
            if (TryParseChangeset(info.Name, out var device, out var seq)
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

        var own = await _transport.ListAsync($"devices/{_state.DeviceId}/s/", null, ct).ConfigureAwait(false);
        var ownSnapshots = own.Select(i => TryParseSnapshot(i.Name, out _, out var n, out var seq) ? (N: n, OwnSeq: seq, i.Name) : default)
            .Where(s => s.N > 0)
            .ToList();
        var ownProgress = own.Select(i => TryParseListed(i.Name, "s", ".cur", out _, out var n) ? (N: n, i.Name) : default)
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
        var sealedBytes = _library.Sealer.Seal(SyncCodec.PackSnapshot(snapshot), SealedAad(_library.LibraryId, "ss", _state.DeviceId, next));
        var written = false;
        if (sealedBytes.Length > _transport.Capabilities.MaxObjectBytes)
        {
            // Too large for one object. The progress object still goes up. Without it the other devices could not
            // delete old changesets. A device far behind reads changesets instead.
            Profile.Add("snapshot.tooLarge", TimeSpan.Zero, sealedBytes.Length);
        }
        // False means an earlier attempt whose reply was lost already wrote this number. The next
        // snapshot takes a number after it.
        else if (await _transport.PutNewAsync(SnapshotName(_state.DeviceId, next, ownSeq), sealedBytes, ct).ConfigureAwait(false))
        {
            progress.OwnSeq = ownSeq;
            written = true;
            Profile.Add("snapshot.written", TimeSpan.Zero, sealedBytes.Length);
        }
        var cursorsOnly = snapshot with { Records = new List<SyncRecord>() };
        await _transport.PutNewAsync(
            ProgressName(_state.DeviceId, next),
            _library.Sealer.Seal(SyncCodec.PackSnapshot(cursorsOnly), SealedAad(_library.LibraryId, "sp", _state.DeviceId, next)),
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
        DateTimeOffset? now = _time.GetUtcNow();
        var candidates = _listing
            .Where(i => TryParseChangeset(i.Name, out var device, out var seq)
                && device == _state.DeviceId && seq <= _state.Snapshots.OwnSeq && seq < _state.NextSeq - 1
                && i.Created is { } created && now.Value - created >= _options.KeepChangesetsFor)
            .Select(i => (i.Name, Seq: TryParseSeq(i.Name, out var s) ? s : 0))
            .OrderBy(c => c.Seq)
            .ToList();
        if (candidates.Count == 0)
            return;

        var lastWrite = new Dictionary<string, DateTimeOffset?>(StringComparer.Ordinal);
        foreach (var info in _listing)
        {
            var parts = info.Name.Split('/');
            if (parts.Length < 3 || parts[0] != "devices" || parts[1] == _state.DeviceId)
                continue;
            var seen = lastWrite.TryGetValue(parts[1], out var before);
            lastWrite[parts[1]] = info.Created is null || (seen && before is null) ? null : Max(before, info.Created);
        }
        var active = lastWrite
            .Where(w => w.Value is null || now.Value - w.Value.Value < _options.QuietDeviceAfter)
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
                var reads = await ReadSealedAsync(stale.Select(d => (d, progressObjects[d], ProgressName(d, progressObjects[d]), "sp")).ToList(), ct).ConfigureAwait(false);
                for (var i = 0; i < stale.Count; i++)
                {
                    if (reads[i] is not { } bytes || Open(bytes, stale[i], progressObjects[stale[i]], "sp") is not { } report)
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
    private async Task<byte[]?[]> ReadSealedAsync(List<(string Device, long N, string Name, string Tag)> wanted, CancellationToken ct)
    {
        var window = Math.Max(1, _transport.Capabilities.MaxParallelReads);
        var bytes = new byte[]?[wanted.Count];
        for (var start = 0; start < wanted.Count; start += window)
        {
            var batch = Enumerable.Range(start, Math.Min(window, wanted.Count - start)).ToList();
            var read = await Task.WhenAll(batch.Select(i => TryGetAsync(wanted[i].Name, ct))).ConfigureAwait(false);
            for (var k = 0; k < batch.Count; k++)
                bytes[batch[k]] = read[k];
        }
        return bytes;
    }

    /// <summary>Returns null for a snapshot in a format this version does not know.</summary>
    private SyncSnapshot? Open(byte[] bytes, string device, long n, string tag)
    {
        var snapshot = SyncCodec.UnpackSnapshot(_library.Sealer.Open(bytes, SealedAad(_library.LibraryId, tag, device, n)));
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
            if (TryParseSnapshot(info.Name, out var device, out var n, out var ownSeq) && device != _state.DeviceId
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
            if (TryParseListed(info.Name, "s", ".cur", out var device, out var n) && device != _state.DeviceId)
                newest[device] = Math.Max(newest.GetValueOrDefault(device), n);
        }
        return newest;
    }

    private static string SnapshotName(string deviceId, long n, long ownSeq) =>
        string.Create(CultureInfo.InvariantCulture, $"devices/{deviceId}/s/{n:D12}-{ownSeq:D12}.snp");

    private static string ProgressName(string deviceId, long n) =>
        string.Create(CultureInfo.InvariantCulture, $"devices/{deviceId}/s/{n:D12}.cur");

    private static string SealedAad(string libraryId, string tag, string deviceId, long n) =>
        string.Create(CultureInfo.InvariantCulture, $"{libraryId}|{tag}|{deviceId}|{n}");

    private static bool TryParseChangeset(string name, out string device, out long seq) =>
        TryParseListed(name, "c", ".chg", out device, out seq);

    private static bool TryParseSnapshot(string name, out string device, out long n, out long ownSeq)
    {
        ownSeq = 0;
        n = 0;
        if (!TryParseListedText(name, "s", ".snp", out device, out var number))
            return false;
        var dash = number.IndexOf('-', StringComparison.Ordinal);
        return dash > 0
            && long.TryParse(number.AsSpan(0, dash), NumberStyles.None, CultureInfo.InvariantCulture, out n)
            && long.TryParse(number.AsSpan(dash + 1), NumberStyles.None, CultureInfo.InvariantCulture, out ownSeq);
    }

    /// <summary>Reads <c>devices/&lt;device&gt;/&lt;folder&gt;/&lt;number&gt;&lt;extension&gt;</c>.</summary>
    private static bool TryParseListed(string name, string folder, string extension, out string device, out long number)
    {
        number = 0;
        return TryParseListedText(name, folder, extension, out device, out var text)
            && long.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out number);
    }

    private static bool TryParseListedText(string name, string folder, string extension, out string device, out string number)
    {
        device = "";
        number = "";
        var parts = name.Split('/');
        if (parts.Length != 4 || parts[0] != "devices" || parts[2] != folder || !parts[3].EndsWith(extension, StringComparison.Ordinal))
            return false;
        device = parts[1];
        number = parts[3][..^extension.Length];
        return true;
    }
}
