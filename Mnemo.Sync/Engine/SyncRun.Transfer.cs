using Mnemo.Sync;
using Mnemo.Sync.Codec;
using Mnemo.Sync.Crypto;
using Mnemo.Sync.State;

namespace Mnemo.Sync.Engine;

internal sealed partial class SyncRun
{
    /// <summary>
    /// Seals records into changesets that fit the object size of the transport. They are saved with the state change
    /// before anything is uploaded. Compression only makes an object smaller. Half the limit is therefore a safe size
    /// for the raw records.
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
        var devices = all
            .Select(i => i.Name.Split('/'))
            .Where(p => p.Length > 1 && p[1] != _state.DeviceId)
            .Select(p => p[1])
            .Distinct(StringComparer.Ordinal)
            .Order(StringComparer.Ordinal)
            .ToList();

        foreach (var device in devices)
        {
            if (_state.Quarantined.ContainsKey(device))
                continue;
            var cursorBefore = _state.Cursors.GetValueOrDefault(device);
            try
            {
                var prefix = $"devices/{device}/c/";
                await PullDeviceAsync(device, all.Select(i => i.Name).Where(n => n.StartsWith(prefix, StringComparison.Ordinal)), ct).ConfigureAwait(false);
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
    private async Task PullDeviceAsync(string device, IEnumerable<string> seen, CancellationToken ct)
    {
        _state.Cursors.TryGetValue(device, out var cursor);
        var after = cursor > 0 ? ChangesetName(device, cursor) : null;
        var listed = await _transport.ListAsync($"devices/{device}/c/", after, ct).ConfigureAwait(false);

        // Two listings can each miss a fresh object, so what either one showed counts.
        var seqs = new SortedSet<long>();
        foreach (var name in listed.Select(i => i.Name).Concat(seen))
        {
            if (TryParseSeq(name, out var seq) && seq > cursor)
                seqs.Add(seq);
        }
        if (seqs.Count > 0)
            NoteWork();
        var fetched = new List<SyncRecord>();
        try
        {
            for (var seq = cursor + 1; seqs.Count > 0 && seq <= seqs.Max; seq++)
            {
                // A gap means a later object is visible before an earlier one. The earlier one is
                // read by name, and if it really is not there yet the pull waits: skipping would
                // lose its changes for good.
                var name = ChangesetName(device, seq);
                var bytes = seqs.Contains(seq)
                    ? await _transport.GetAsync(name, ct).ConfigureAwait(false)
                    : await TryGetAsync(name, ct).ConfigureAwait(false);
                if (bytes is null)
                    break;
                var changeset = SyncCodec.Unpack(_library.Sealer.Open(bytes, Aad(_library.LibraryId, device, seq)));
                if (changeset.DeviceId != device || changeset.Seq != seq)
                    throw new SyncIntegrityException("A changeset does not belong to the slot it was found in.");
                fetched.AddRange(changeset.Records);
                cursor = seq;
            }
        }
        finally
        {
            // The changesets before a bad or missing one are good and stay fetched. Reads still in
            // flight are stopped and their outcome dropped.
            _state.Pending.AddRange(fetched);
            _fetched += fetched.Count;
            _state.Cursors[device] = cursor;
        }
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
