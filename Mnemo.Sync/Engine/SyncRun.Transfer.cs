using Mnemo.Sync;
using Mnemo.Sync.Codec;
using Mnemo.Sync.Crypto;
using Mnemo.Sync.State;

namespace Mnemo.Sync.Engine;

internal sealed partial class SyncRun
{
    /// <summary>
    /// Seals records into changesets that fit the transport's object size and saves them with
    /// the state change, before anything is uploaded. Compression only shrinks an object, so a
    /// raw size budget of half the limit is safe.
    /// </summary>
    private async Task SealAsync(List<SyncRecord> records, CancellationToken ct)
    {
        if (records.Count > 0)
            NoteWork();
        var budget = Math.Max(1, _transport.Capabilities.MaxObjectBytes / 2);
        var batch = new List<SyncRecord>();
        long size = 0;
        foreach (var record in records)
        {
            var weight = (record.Body?.Length ?? 0) + (record.BaseBody?.Length ?? 0) + 256L
                + (record.OlderBases?.Sum(o => o.Body.Length) ?? 0);
            if (batch.Count > 0 && size + weight > budget)
            {
                SealBatch(batch);
                batch = new List<SyncRecord>();
                size = 0;
            }
            batch.Add(record);
            size += weight;
        }
        if (batch.Count > 0)
            SealBatch(batch);
        if (records.Count > 0)
            await SaveAsync(ct).ConfigureAwait(false);
    }

    private void SealBatch(List<SyncRecord> batch)
    {
        var seq = _state.NextSeq++;
        _state.Snapshots.Since++;
        var packed = SyncCodec.Pack(new SyncChangeset(_state.DeviceId, seq, batch));
        var sealedBytes = _library.Sealer.Seal(packed, Aad(_library.LibraryId, _state.DeviceId, seq));
        _state.Outbox.Add(new OutboxItem
        {
            Seq = seq,
            Bytes = sealedBytes,
            Hash = HashOf(Convert.ToBase64String(sealedBytes)),
            Blobs = LocalReferences(batch),
        });
    }

    private async Task UploadAsync(CancellationToken ct)
    {
        if (_state.Outbox.Count > 0 || (_assets is not null && _state.UnsentBlobs.Count > 0))
            NoteWork();
        if (_assets is not null && _state.UnsentBlobs.Count > 0)
        {
            await UploadBlobsAsync(_state.UnsentBlobs.Order(StringComparer.Ordinal).ToList(), ct).ConfigureAwait(false);
            await SaveAsync(ct).ConfigureAwait(false);
        }
        while (_state.Outbox.Count > 0)
        {
            var item = _state.Outbox[0];
            await UploadBlobsAsync(item.Blobs, ct).ConfigureAwait(false);
            var name = ChangesetName(_state.DeviceId, item.Seq);
            if (!await _transport.PutNewAsync(name, item.Bytes, ct).ConfigureAwait(false))
            {
                // A lost reply to an earlier attempt leaves the very same bytes behind. Anything
                // else in this slot means another history is using this device id.
                var existing = await _transport.GetAsync(name, ct).ConfigureAwait(false);
                if (HashOf(Convert.ToBase64String(existing)) != item.Hash)
                {
                    throw new SyncPausedException(
                        SyncPauseReason.DeviceIdentityConflict,
                        "A different changeset already sits in this device's slot.");
                }
            }
            _state.Outbox.RemoveAt(0);
            await SaveAsync(ct).ConfigureAwait(false);
        }
    }

    private async Task PullAsync(CancellationToken ct)
    {
        var all = await _transport.ListAsync("devices/", null, ct).ConfigureAwait(false);
        _listing = all;
        var devices = all
            .Select(i => i.Name.Split('/'))
            .Where(p => p.Length > 1 && p[1] != _state.DeviceId)
            .Select(p => p[1])
            .Distinct(StringComparer.Ordinal)
            .Order(StringComparer.Ordinal)
            .ToList();

        // A device far behind, such as a new one, starts from the newest snapshots and reads only
        // the changesets written after them.
        if (WorthJoining(devices))
            await Profile.TimeAsync("snapshot.join", () => JoinFromSnapshotsAsync(devices, ct)).ConfigureAwait(false);

        foreach (var device in devices)
        {
            if (_state.Quarantined.ContainsKey(device))
                continue;
            var cursorBefore = _state.Cursors.GetValueOrDefault(device);
            try
            {
                var prefix = $"devices/{device}/c/";
                await PullDeviceAsync(device, all.Select(i => i.Name).Where(n => n.StartsWith(prefix, StringComparison.Ordinal)).ToList(), ct).ConfigureAwait(false);
            }
            catch (SyncIntegrityException ex)
            {
                // One device's bad object must not stop everyone else's changes from arriving.
                _state.Quarantined[device] = ex.Message;
            }
            if (_state.Cursors.GetValueOrDefault(device) != cursorBefore || _state.Quarantined.ContainsKey(device))
                await SaveAsync(ct).ConfigureAwait(false);
        }
    }

    /// <param name="seen">Names of this device's changesets an earlier listing in the run already showed.</param>
    private async Task PullDeviceAsync(string device, IReadOnlyList<string> seen, CancellationToken ct)
    {
        var gap = await PullChangesetsAsync(device, seen, ct).ConfigureAwait(false);
        if (gap is null)
            return;

        // A missing changeset with later ones after it is either not visible yet or was deleted
        // once a snapshot covered it. The listed name of the device's newest snapshot tells which:
        // if it covers the gap, the pull goes on after it. Otherwise the pull waits, because skipping
        // would lose changes.
        if (!NewestSnapshots().TryGetValue(device, out var snapshot) || snapshot.OwnSeq < gap)
            return;
        await JoinFromSnapshotsAsync(new[] { device }, ct).ConfigureAwait(false);
        if (_state.Cursors.GetValueOrDefault(device) >= gap)
            await PullChangesetsAsync(device, seen, ct).ConfigureAwait(false);
    }

    /// <summary>Reads the device's changesets after its cursor, in order. Returns the first one missing, if any.</summary>
    private async Task<long?> PullChangesetsAsync(string device, IReadOnlyList<string> seen, CancellationToken ct)
    {
        var cursor = _state.Cursors.GetValueOrDefault(device);
        var after = cursor > 0 ? ChangesetName(device, cursor) : null;
        var listed = await _transport.ListAsync($"devices/{device}/c/", after, ct).ConfigureAwait(false);

        // Two listings can each miss a fresh object, so what either one showed counts.
        long last = 0;
        foreach (var name in listed.Select(i => i.Name).Concat(seen))
        {
            if (TryParseSeq(name, out var seq) && seq > cursor)
                last = Math.Max(last, seq);
        }
        if (last == 0)
            return null;
        NoteWork();

        var fetched = new List<SyncRecord>();
        long? gap = null;
        var window = Math.Max(1, _transport.Capabilities.MaxParallelReads);
        var inFlight = new Queue<(long Seq, Task<byte[]?> Read)>();
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var next = cursor + 1;
        try
        {
            while (true)
            {
                while (inFlight.Count < window && next <= last)
                {
                    inFlight.Enqueue((next, TryGetAsync(ChangesetName(device, next), stop.Token)));
                    next++;
                }
                if (inFlight.Count == 0)
                    break;
                var (seq, read) = inFlight.Dequeue();
                var bytes = await read.ConfigureAwait(false);
                if (bytes is null)
                {
                    gap = seq;
                    break;
                }
                var changeset = SyncCodec.Unpack(_library.Sealer.Open(bytes, Aad(_library.LibraryId, device, seq)));
                if (changeset.DeviceId != device || changeset.Seq != seq)
                    throw new SyncIntegrityException("A changeset does not belong to the slot it was found in.");
                fetched.AddRange(changeset.Records);
                cursor = seq;
                _state.Snapshots.Since++;
            }
        }
        finally
        {
            // The changesets before a bad or missing one are good and stay fetched. Reads still in
            // flight are stopped and their outcome dropped.
            _state.Pending.AddRange(fetched);
            _fetched += fetched.Count;
            _state.Cursors[device] = Math.Max(_state.Cursors.GetValueOrDefault(device), cursor);
            stop.Cancel();
            foreach (var (_, read) in inFlight)
            {
                try
                {
                    await read.ConfigureAwait(false);
                }
                catch (Exception ex) when (ex is SyncTransportException or OperationCanceledException)
                {
                }
            }
        }
        return gap;
    }

    private async Task<byte[]?> TryGetAsync(string name, CancellationToken ct)
    {
        try
        {
            return await _transport.GetAsync(name, ct).ConfigureAwait(false);
        }
        catch (SyncTransportException ex) when (ex.Failure == SyncTransportFailure.NotFound)
        {
            return null;
        }
    }
}
