using System.Text.Json;
using Mnemo.Sync;
using Mnemo.Sync.Crypto;
using Mnemo.Sync.Engine;

namespace Mnemo.Sync.Transports.GoogleDrive;

/// <summary>
/// Stores sync objects as files in the hidden app data folder of Google Drive, over the v3 REST API. Drive has no
/// conditional write and allows duplicate names. A put therefore looks the name up again after the create.
/// </summary>
/// <remarks>
/// The listings and the changes feed of Drive can lag seconds behind a write. A name this device wrote is always
/// listed. A read or delete that finds nothing looks once more before it gives up. Each request has its own time
/// limit. The HttpClient must have none.
/// </remarks>
public sealed partial class GoogleDriveTransport : ISyncTransport, ISyncTransportMeter
{
    private const string Files = "https://www.googleapis.com/drive/v3/files";
    private const string FileFields = "id,name,size,createdTime";
    private const int IdBatch = 20;

    /// <summary>How long a read or delete waits before it looks again for a file Drive did not show yet.</summary>
    internal static readonly TimeSpan LagWait = TimeSpan.FromSeconds(2);

    private readonly DriveApi _api;
    private readonly TimeProvider _time;
    private readonly ISyncCacheStore? _cache;
    private readonly DriveIndex _index = new();
    private readonly SemaphoreSlim _gate = new(1, 1);

    // Downloads run a few at a time outside the gate so a device that is behind reads faster. Lists, creates and
    // deletes run one at a time.
    private const int ParallelDownloads = 4;
    private readonly SemaphoreSlim _downloads = new(ParallelDownloads, ParallelDownloads);
    private readonly Queue<string> _ids = new();

    /// <param name="cache">Keeps the index between runs so a start only reads the changes feed. Without it every
    /// start walks the folder.</param>
    public GoogleDriveTransport(
        HttpClient http,
        IGoogleTokenSource tokens,
        TimeProvider? time = null,
        Func<TimeSpan, CancellationToken, Task>? delay = null,
        ISyncCacheStore? cache = null)
    {
        _time = time ?? TimeProvider.System;
        _api = new DriveApi(http, tokens, _time, delay);
        _cache = cache;
    }

    public TransportCapabilities Capabilities => new(32L * 1024 * 1024) { MaxParallelReads = ParallelDownloads };

    public SyncTally TakeUsage() => _api.TakeUsage();

    /// <summary>
    /// Forgets every name and the feed position. Call it when the signed-in Google account changes.
    /// A cached index stays on disk under its own account and is never read for another one.
    /// </summary>
    public async Task ResetAsync()
    {
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            _index.Reset();
            _ids.Clear();
            ForgetAccount();
        }
        finally
        {
            _gate.Release();
        }
    }

    public Task<IReadOnlyList<SyncObjectInfo>> ListAsync(string prefix, string? afterName, CancellationToken cancellationToken) =>
        LockedAsync<IReadOnlyList<SyncObjectInfo>>(async () =>
        {
            await RefreshAsync(cancellationToken).ConfigureAwait(false);
            return _index.Listed(prefix, afterName)
                .OrderBy(f => f.Name, StringComparer.Ordinal)
                .Select(f => new SyncObjectInfo(f.Name, f.Size) { Tag = f.Id, Created = CreatedTime(f) })
                .ToList();
        });

    public async Task<byte[]> GetAsync(string name, CancellationToken cancellationToken)
    {
        var (file, listed) = await LockedAsync(async () =>
        {
            await RefreshAsync(cancellationToken).ConfigureAwait(false);
            var listed = _index.Named(name).Count > 0;
            var file = (await FindAsync(name, cancellationToken).ConfigureAwait(false)).FirstOrDefault()
                ?? throw new SyncTransportException(SyncTransportFailure.NotFound, "The object is not in Google Drive.");
            return (file, listed);
        }).ConfigureAwait(false);
        try
        {
            return await DownloadAsync(file, cancellationToken).ConfigureAwait(false);
        }
        catch (SyncTransportException ex) when (ex.Failure == SyncTransportFailure.NotFound && listed)
        {
            // The file is listed but not found. Drive may still lag behind a write and it is looked up once more.
            await _api.DelayAsync(LagWait, cancellationToken).ConfigureAwait(false);
            var again = await LockedAsync(async () => (await LookupAsync(name, cancellationToken).ConfigureAwait(false)).FirstOrDefault()).ConfigureAwait(false);
            if (again is null)
                throw;
            return await DownloadAsync(again, cancellationToken).ConfigureAwait(false);
        }
    }

    public Task<bool> PutNewAsync(string name, ReadOnlyMemory<byte> data, CancellationToken cancellationToken)
    {
        var bytes = data.ToArray();
        return LockedAsync(async () =>
        {
            await RefreshAsync(cancellationToken).ConfigureAwait(false);

            // Only a library header is looked up first when the index lacks it. This avoids creating one beside one
            // the feed has not shown yet. For any other name the lookup after the create finds an older file and the
            // oldest one wins.
            var known = name.StartsWith(LibrarySession.HeaderPrefix, StringComparison.Ordinal)
                ? await FindAsync(name, cancellationToken).ConfigureAwait(false)
                : _index.Named(name);
            if (known.Count > 0)
                return false;

            var id = await NextIdAsync(cancellationToken).ConfigureAwait(false);
            var created = bytes.Length >= ResumableFrom
                ? await CreateResumableAsync(id, name, bytes, cancellationToken).ConfigureAwait(false)
                : await CreateMultipartAsync(id, name, bytes, cancellationToken).ConfigureAwait(false);
            _index.Pin(created);

            // Two devices can both create the name. The oldest file keeps it and every device picks the same one. The
            // other device removes its own copy.
            var same = (await LookupAsync(name, cancellationToken).ConfigureAwait(false)).Where(f => f.Id != created.Id).Append(created).ToList();
            var won = DriveIndex.Ordered(same)[0].Id == created.Id;
            if (!won)
                await DeleteFileAsync(created.Id, cancellationToken).ConfigureAwait(false);
            await SaveCacheAsync(cancellationToken).ConfigureAwait(false);
            return won;
        });
    }

    public Task DeleteAsync(string name, CancellationToken cancellationToken) =>
        LockedAsync(async () =>
        {
            await RefreshAsync(cancellationToken).ConfigureAwait(false);
            var known = _index.Named(name).ToList();
            foreach (var file in known.Concat(await LookupAsync(name, cancellationToken).ConfigureAwait(false)).DistinctBy(f => f.Id).ToList())
                await DeleteFileAsync(file.Id, cancellationToken).ConfigureAwait(false);

            // A lookup right after a write can miss the file. A second one after a pause finds it.
            await _api.DelayAsync(LagWait, cancellationToken, "wait.lagDelete").ConfigureAwait(false);
            foreach (var file in await LookupAsync(name, cancellationToken).ConfigureAwait(false))
                await DeleteFileAsync(file.Id, cancellationToken).ConfigureAwait(false);
            await SaveCacheAsync(cancellationToken).ConfigureAwait(false);
            return true;
        });

    /// <summary>
    /// Deletes objects that were written a while ago, such as old changesets. It refreshes once and looks up only
    /// names the index does not know. It does not wait for a late listing because only a new file can be missing from
    /// one.
    /// </summary>
    public Task DeleteManyAsync(IReadOnlyList<string> names, CancellationToken cancellationToken) =>
        LockedAsync(async () =>
        {
            await RefreshAsync(cancellationToken).ConfigureAwait(false);
            foreach (var name in names)
            {
                var known = _index.Named(name).ToList();
                var files = known.Count > 0 ? known : await LookupAsync(name, cancellationToken).ConfigureAwait(false);
                foreach (var file in files)
                    await DeleteFileAsync(file.Id, cancellationToken).ConfigureAwait(false);
            }
            await SaveCacheAsync(cancellationToken).ConfigureAwait(false);
            return true;
        });

    private static DateTimeOffset? CreatedTime(DriveFile file) =>
        DateTimeOffset.TryParse(file.Created, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal, out var created) ? created : null;

    private async Task<T> LockedAsync<T>(Func<Task<T>> body)
    {
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            return await body().ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is KeyNotFoundException or InvalidOperationException or FormatException or JsonException)
        {
            throw new SyncTransportException(SyncTransportFailure.Transient, "Google Drive answered with something unexpected.", inner: ex);
        }
        finally
        {
            _gate.Release();
        }
    }

    // A 404 does not change the index. Right after a write it can be lag, and a real delete is reported by the feed.
    private async Task<byte[]> DownloadAsync(DriveFile file, CancellationToken cancellationToken)
    {
        await _downloads.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            using var response = await _api.SendAsync(
                () => new HttpRequestMessage(HttpMethod.Get, $"{Files}/{Uri.EscapeDataString(file.Id)}?alt=media"),
                cancellationToken,
                DriveApi.UploadTimeout).ConfigureAwait(false);
            return await response.Content.ReadAsByteArrayAsync(cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is InvalidOperationException or IOException)
        {
            throw new SyncTransportException(SyncTransportFailure.Transient, "Google Drive answered with something unexpected.", inner: ex);
        }
        finally
        {
            _downloads.Release();
        }
    }

    /// <summary>
    /// The files with this name in the index, or from an exact lookup when the index has none. Refresh first.
    /// </summary>
    private async Task<IReadOnlyList<DriveFile>> FindAsync(string name, CancellationToken cancellationToken)
    {
        var known = _index.Named(name);
        return known.Count > 0 ? known : await LookupAsync(name, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>A query for the exact name. It finds a file the changes feed has not reported yet.</summary>
    private async Task<List<DriveFile>> LookupAsync(string name, CancellationToken cancellationToken)
    {
        var url = $"{Files}?spaces=appDataFolder&pageSize=100&fields=files({FileFields})&q={Uri.EscapeDataString("name = " + DriveApi.Quote(name) + " and trashed = false")}";
        using var document = await _api.SendJsonAsync(() => new HttpRequestMessage(HttpMethod.Get, url), cancellationToken).ConfigureAwait(false);
        var found = new List<DriveFile>();
        if (document.RootElement.TryGetProperty("files", out var files))
        {
            foreach (var element in files.EnumerateArray())
            {
                if (DriveIndex.ReadFile(element) is { } file && file.Name == name)
                {
                    found.Add(file);
                    _index.Upsert(file);
                }
            }
        }
        return DriveIndex.Ordered(found);
    }

    private async Task DeleteFileAsync(string id, CancellationToken cancellationToken)
    {
        try
        {
            using var response = await _api.SendAsync(
                () => new HttpRequestMessage(HttpMethod.Delete, $"{Files}/{Uri.EscapeDataString(id)}"),
                cancellationToken).ConfigureAwait(false);
        }
        catch (SyncTransportException ex) when (ex.Failure == SyncTransportFailure.NotFound)
        {
            // Already deleted.
        }
        _index.Remove(id);
    }

    /// <summary>
    /// The ids are chosen here. When the reply to a create is lost and it is sent again, Drive answers 409 for the
    /// file it already made and does not make a second one.
    /// </summary>
    private async Task<string> NextIdAsync(CancellationToken cancellationToken)
    {
        if (_ids.Count == 0)
        {
            using var document = await _api.SendJsonAsync(
                () => new HttpRequestMessage(HttpMethod.Get, $"{Files}/generateIds?count={IdBatch}&space=appDataFolder"),
                cancellationToken).ConfigureAwait(false);
            foreach (var id in document.RootElement.GetProperty("ids").EnumerateArray())
                _ids.Enqueue(id.GetString()!);
        }
        return _ids.Dequeue();
    }
}
