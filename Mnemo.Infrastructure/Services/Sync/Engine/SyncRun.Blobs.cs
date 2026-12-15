using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Codec;
using Mnemo.Infrastructure.Services.Sync.Crypto;
using Mnemo.Infrastructure.Services.Sync.State;

namespace Mnemo.Infrastructure.Services.Sync.Engine;

internal sealed partial class SyncRun
{
    private static readonly TimeSpan RejectedRetry = TimeSpan.FromDays(1);
    private static readonly TimeSpan LongestBackOff = TimeSpan.FromHours(6);

    private readonly HashSet<string> _blobsNotSent = new(StringComparer.Ordinal);
    private Dictionary<string, long>? _remoteBlobs;
    private int _blobsUploaded;
    private int _blobsDownloaded;
    private int _blobsRejected;
    private int _blobsSkipped;

    private static string BlobName(string blobId) => "blobs/" + blobId;

    private static string BlobAad(string libraryId, string blobId) => $"{libraryId}|blob|{blobId}";

    /// <summary>The assets the live records in a batch name that this device holds and has not uploaded yet.</summary>
    private List<string> LocalReferences(List<SyncRecord> batch)
    {
        var names = new List<string>();
        if (_assets is null)
            return names;
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var record in batch)
        {
            if (record.Deleted || record.Body is null)
                continue;
            foreach (var name in _assets.FindReferences(record.Body))
            {
                if (seen.Add(name) && !_state.UploadedBlobs.Contains(name) && _assets.Exists(name))
                    names.Add(name);
            }
        }
        return names;
    }

    private async Task<Dictionary<string, long>> ListRemoteBlobsAsync(CancellationToken ct)
    {
        var listed = await _transport.ListAsync("blobs/", null, ct).ConfigureAwait(false);
        _remoteBlobs = listed.ToDictionary(i => i.Name["blobs/".Length..], i => i.Size, StringComparer.Ordinal);
        return _remoteBlobs;
    }

    /// <summary>
    /// Puts assets before the changeset that names them, so a device reading the changeset can
    /// find them. A transport failure leaves the outbox as it was for the next run.
    /// </summary>
    private async Task UploadBlobsAsync(IReadOnlyList<string> names, CancellationToken ct)
    {
        if (_assets is null)
            return;
        foreach (var name in names)
        {
            if (_state.UploadedBlobs.Contains(name))
            {
                _state.DropUnsent(name);
                continue;
            }
            if (_blobsNotSent.Contains(name))
                continue;

            var blobId = _library.Sealer.BlobId(name);
            var remote = _remoteBlobs ?? await ListRemoteBlobsAsync(ct).ConfigureAwait(false);
            if (remote.ContainsKey(blobId))
            {
                _state.MarkUploaded(name);
                continue;
            }

            var plain = await _assets.ReadAsync(name, ct).ConfigureAwait(false);
            if (plain is null)
            {
                // The changeset still goes up without it, and the asset follows once the file is whole again.
                _state.MarkUnsent(name);
                _blobsNotSent.Add(name);
                continue;
            }
            var sealedBytes = _library.Sealer.Seal(SyncCodec.PackBlob(plain), BlobAad(_library.LibraryId, blobId));
            if (sealedBytes.Length > _transport.Capabilities.MaxObjectBytes)
            {
                _state.DropUnsent(name);
                _blobsNotSent.Add(name);
                _blobsSkipped++;
                continue;
            }

            // False means the blob is already there, from another device or a reply that was lost.
            try
            {
                await _transport.PutNewAsync(BlobName(blobId), sealedBytes, ct).ConfigureAwait(false);
            }
            catch (SyncTransportException ex) when (ex.Failure == SyncTransportFailure.TooLarge)
            {
                // The cloud refused it for size, so retrying every run would wedge the outbox behind it.
                _state.DropUnsent(name);
                _blobsNotSent.Add(name);
                _blobsSkipped++;
                continue;
            }
            remote[blobId] = sealedBytes.Length;
            _state.MarkUploaded(name);
            _blobsUploaded++;
        }
    }

    private void NoteWantedBlobs(string? body)
    {
        if (_assets is null || body is null)
            return;
        foreach (var name in _assets.FindReferences(body))
        {
            if (!_state.WantedBlobs.ContainsKey(name) && !_assets.Exists(name))
                _state.Want(name, new WantedBlob());
        }
    }

    /// <summary>
    /// Runs once per state: every live entity's asset names join the wanted or unsent set, which
    /// covers entities applied before this device synced assets.
    /// </summary>
    private async Task SeedBlobsAsync(CancellationToken ct)
    {
        if (_assets is null || _state.BlobSeedDone)
            return;
        foreach (var entity in _state.Entities.Values)
        {
            if (entity.Deleted || entity.Body is null)
                continue;
            foreach (var name in _assets.FindReferences(entity.Body))
            {
                if (!_assets.Exists(name))
                {
                    if (!_state.WantedBlobs.ContainsKey(name))
                        _state.Want(name, new WantedBlob());
                }
                else if (!_state.UploadedBlobs.Contains(name))
                {
                    _state.MarkUnsent(name);
                }
            }
        }
        _state.BlobSeedDone = true;
        await SaveAsync(ct).ConfigureAwait(false);
    }

    /// <summary>
    /// Fetches the wanted assets that are due, the longest waiting first. Nothing is ever dropped:
    /// an absent asset backs off, and one that fails to open or verify waits a day before the next try.
    /// </summary>
    private async Task DownloadWantedAsync(CancellationToken ct)
    {
        if (_assets is null)
            return;
        _pending?.Replace(_state.WantedBlobs.Keys);
        var now = _time.GetUtcNow().ToUnixTimeMilliseconds();
        var due = _state.WantedBlobs
            .Where(w => w.Value.NextTryMs <= now)
            .OrderBy(w => w.Value.NextTryMs)
            .ThenBy(w => w.Key, StringComparer.Ordinal)
            .Select(w => w.Key)
            .ToList();
        if (due.Count > 0)
        {
            NoteWork();
            var remote = await ListRemoteBlobsAsync(ct).ConfigureAwait(false);
            var gets = 0;
            foreach (var name in due)
            {
                if (_assets.Exists(name))
                {
                    _state.Unwant(name);
                    continue;
                }
                var blobId = _library.Sealer.BlobId(name);
                if (!remote.TryGetValue(blobId, out var size))
                    BackOff(name, now);
                else if (size > SyncCodec.MaxSealedBlobBytes)
                    Reject(name, now);
                else if (gets++ < _options.MaxBlobDownloadsPerRun)
                    await DownloadAsync(name, blobId, now, ct).ConfigureAwait(false);
            }
            await SaveAsync(ct).ConfigureAwait(false);
        }
        _pending?.Replace(_state.WantedBlobs.Keys);
    }

    private async Task DownloadAsync(string name, string blobId, long now, CancellationToken ct)
    {
        byte[] sealedBytes;
        try
        {
            sealedBytes = await _transport.GetAsync(BlobName(blobId), ct).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is IOException
            || ex is SyncTransportException { Failure: SyncTransportFailure.NotFound or SyncTransportFailure.Transient or SyncTransportFailure.RateLimited })
        {
            BackOff(name, now);
            return;
        }

        try
        {
            var plain = SyncCodec.UnpackBlob(_library.Sealer.Open(sealedBytes, BlobAad(_library.LibraryId, blobId)));
            if (await _assets!.WriteVerifiedAsync(name, plain, ct).ConfigureAwait(false))
            {
                _state.Unwant(name);
                _state.MarkUploaded(name);
                _blobsDownloaded++;
            }
            else
            {
                Reject(name, now);
            }
        }
        catch (SyncIntegrityException)
        {
            Reject(name, now);
        }
        catch (Exception ex) when (ex is SyncKeyUnavailableException or IOException)
        {
            BackOff(name, now);
        }
    }

    private void BackOff(string name, long now)
    {
        var attempts = _state.WantedBlobs.TryGetValue(name, out var entry) ? entry.Attempts : 0;
        var delay = TimeSpan.FromMinutes(Math.Pow(2, Math.Min(attempts, 16)));
        if (delay > LongestBackOff)
            delay = LongestBackOff;
        _state.Want(name, new WantedBlob { Attempts = attempts + 1, NextTryMs = now + (long)delay.TotalMilliseconds });
    }

    private void Reject(string name, long now)
    {
        var attempts = _state.WantedBlobs.TryGetValue(name, out var entry) ? entry.Attempts : 0;
        _state.Want(name, new WantedBlob { Attempts = attempts + 1, NextTryMs = now + (long)RejectedRetry.TotalMilliseconds });
        _blobsRejected++;
    }
}
