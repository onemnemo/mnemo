using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Codec;
using Mnemo.Infrastructure.Services.Sync.Crypto;
using Mnemo.Infrastructure.Services.Sync.State;

namespace Mnemo.Infrastructure.Services.Sync.Engine;

internal sealed partial class SyncRun
{
    /// <summary>
    /// Seals records into changesets that fit the transport's object size and saves them with
    /// the state change, before anything is uploaded. Compression only shrinks an object, so a
    /// raw size budget of half the limit is safe.
    /// </summary>
    private async Task SealAsync(List<SyncRecord> records, CancellationToken ct)
    {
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
            try
            {
                await PullDeviceAsync(device, ct).ConfigureAwait(false);
            }
            catch (SyncIntegrityException ex)
            {
                // One device's bad object must not stop everyone else's changes from arriving.
                _state.Quarantined[device] = ex.Message;
            }
            await SaveAsync(ct).ConfigureAwait(false);
        }
    }

    private async Task PullDeviceAsync(string device, CancellationToken ct)
    {
        _state.Cursors.TryGetValue(device, out var cursor);
        var after = cursor > 0 ? ChangesetName(device, cursor) : null;
        var listed = await _transport.ListAsync($"devices/{device}/c/", after, ct).ConfigureAwait(false);
        var expected = cursor + 1;
        var fetched = new List<SyncRecord>();
        try
        {
            foreach (var info in listed.OrderBy(i => i.Name, StringComparer.Ordinal))
            {
                // A gap means a later object is visible before an earlier one. Waiting is safe,
                // skipping would lose the earlier changes for good.
                if (!TryParseSeq(info.Name, out var seq) || seq != expected)
                    break;
                var bytes = await _transport.GetAsync(info.Name, ct).ConfigureAwait(false);
                var changeset = SyncCodec.Unpack(_library.Sealer.Open(bytes, Aad(_library.LibraryId, device, seq)));
                if (changeset.DeviceId != device || changeset.Seq != seq)
                    throw new SyncIntegrityException("A changeset does not belong to the slot it was found in.");
                fetched.AddRange(changeset.Records);
                cursor = seq;
                expected++;
            }
        }
        finally
        {
            // The changesets before a bad one are good and stay fetched.
            _state.Pending.AddRange(fetched);
            _fetched += fetched.Count;
            _state.Cursors[device] = cursor;
        }
    }
}
