using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Mnemo.Core.Services.Sync;

namespace Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;

/// <summary>
/// Stores sync objects as files in the hidden app data folder of the user's Google Drive. Drive
/// has no conditional write and allows duplicate names, so a put looks the name up first and checks
/// again after the create. Plain HTTP against the v3 REST API, no Google client package.
/// Each request has its own time limit, so the HttpClient given here should have an infinite one.
/// </summary>
public sealed class GoogleDriveTransport : ISyncTransport
{
    private const string Files = "https://www.googleapis.com/drive/v3/files";
    private const string Upload = "https://www.googleapis.com/upload/drive/v3/files";
    private const string Changes = "https://www.googleapis.com/drive/v3/changes";
    private const string FileFields = "id,name,size,createdTime";
    private const int ResumableFrom = 4 * 1024 * 1024;
    private const int IdBatch = 20;

    private static readonly TimeSpan RefreshEvery = TimeSpan.FromSeconds(2);

    private readonly DriveApi _api;
    private readonly TimeProvider _time;
    private readonly DriveIndex _index = new();
    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly Queue<string> _ids = new();
    private DateTimeOffset _refreshed;

    public GoogleDriveTransport(HttpClient http, IGoogleTokenSource tokens, TimeProvider? time = null, Func<TimeSpan, CancellationToken, Task>? delay = null)
    {
        _time = time ?? TimeProvider.System;
        _api = new DriveApi(http, tokens, _time, delay);
    }

    public TransportCapabilities Capabilities => new(32L * 1024 * 1024);

    /// <summary>Forgets every name and the feed position. Call it when the signed-in Google account changes.</summary>
    public async Task ResetAsync()
    {
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            _index.Clear();
            _ids.Clear();
            _refreshed = default;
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
                .Select(f => new SyncObjectInfo(f.Name, f.Size))
                .ToList();
        });

    public Task<byte[]> GetAsync(string name, CancellationToken cancellationToken) =>
        LockedAsync(async () =>
        {
            var file = (await FindAsync(name, cancellationToken).ConfigureAwait(false)).FirstOrDefault()
                ?? throw new SyncTransportException(SyncTransportFailure.NotFound, "The object is not in Google Drive.");
            try
            {
                using var response = await _api.SendAsync(
                    () => new HttpRequestMessage(HttpMethod.Get, $"{Files}/{Uri.EscapeDataString(file.Id)}?alt=media"),
                    cancellationToken,
                    DriveApi.UploadTimeout).ConfigureAwait(false);
                return await response.Content.ReadAsByteArrayAsync(cancellationToken).ConfigureAwait(false);
            }
            catch (SyncTransportException ex) when (ex.Failure == SyncTransportFailure.NotFound)
            {
                _index.Remove(file.Id);
                throw;
            }
        });

    public Task<bool> PutNewAsync(string name, ReadOnlyMemory<byte> data, CancellationToken cancellationToken)
    {
        var bytes = data.ToArray();
        return LockedAsync(async () =>
        {
            if ((await FindAsync(name, cancellationToken).ConfigureAwait(false)).Count > 0)
                return false;

            var id = await NextIdAsync(cancellationToken).ConfigureAwait(false);
            var created = bytes.Length >= ResumableFrom
                ? await CreateResumableAsync(id, name, bytes, cancellationToken).ConfigureAwait(false)
                : await CreateMultipartAsync(id, name, bytes, cancellationToken).ConfigureAwait(false);
            _index.Upsert(created);

            // Two devices can race past the lookup. The oldest file keeps the name, which is the
            // same answer on every device, and the loser removes its own copy.
            var same = (await LookupAsync(name, cancellationToken).ConfigureAwait(false)).Where(f => f.Id != created.Id).Append(created).ToList();
            if (DriveIndex.Ordered(same)[0].Id != created.Id)
            {
                await DeleteFileAsync(created.Id, cancellationToken).ConfigureAwait(false);
                return false;
            }
            return true;
        });
    }

    public Task DeleteAsync(string name, CancellationToken cancellationToken) =>
        LockedAsync(async () =>
        {
            foreach (var file in await LookupAsync(name, cancellationToken).ConfigureAwait(false))
                await DeleteFileAsync(file.Id, cancellationToken).ConfigureAwait(false);
            return true;
        });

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

    private async Task<IReadOnlyList<DriveFile>> FindAsync(string name, CancellationToken cancellationToken)
    {
        await RefreshAsync(cancellationToken).ConfigureAwait(false);
        var known = _index.Named(name);
        return known.Count > 0 ? known : await LookupAsync(name, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>An exact-name query, which sees a file the changes feed has not reported yet.</summary>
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

    private async Task RefreshAsync(CancellationToken cancellationToken)
    {
        var now = _time.GetUtcNow();
        if (_index.Loaded && now - _refreshed < RefreshEvery)
            return;

        if (!_index.Loaded)
        {
            await LoadAsync(cancellationToken).ConfigureAwait(false);
        }
        else
        {
            try
            {
                await ReadChangesAsync(cancellationToken).ConfigureAwait(false);
            }
            catch (SyncTransportException ex) when (ex.Failure == SyncTransportFailure.NotFound || ex.Data.Contains(DriveApi.RejectedKey))
            {
                // A page token Drive no longer knows, so the index is read again from scratch.
                _index.Clear();
                await LoadAsync(cancellationToken).ConfigureAwait(false);
            }
        }
        _refreshed = _time.GetUtcNow();
    }

    private async Task LoadAsync(CancellationToken cancellationToken)
    {
        // The token comes first, so a file created while the walk runs shows up in the next feed read.
        using var start = await _api.SendJsonAsync(
            () => new HttpRequestMessage(HttpMethod.Get, $"{Changes}/startPageToken"), cancellationToken).ConfigureAwait(false);
        var token = start.RootElement.GetProperty("startPageToken").GetString()!;
        _index.Clear();
        string? page = null;
        do
        {
            var url = $"{Files}?spaces=appDataFolder&pageSize=1000&fields=nextPageToken,files({FileFields})&q={Uri.EscapeDataString("trashed = false")}"
                + (page is null ? "" : "&pageToken=" + Uri.EscapeDataString(page));
            using var document = await _api.SendJsonAsync(() => new HttpRequestMessage(HttpMethod.Get, url), cancellationToken).ConfigureAwait(false);
            if (document.RootElement.TryGetProperty("files", out var files))
            {
                foreach (var element in files.EnumerateArray())
                {
                    if (DriveIndex.ReadFile(element) is { } file)
                        _index.Upsert(file);
                }
            }
            page = document.RootElement.TryGetProperty("nextPageToken", out var next) ? next.GetString() : null;
        }
        while (page is not null);
        _index.PageToken = token;
    }

    private async Task ReadChangesAsync(CancellationToken cancellationToken)
    {
        var token = _index.PageToken!;
        while (true)
        {
            var url = $"{Changes}?spaces=appDataFolder&pageSize=1000&includeRemoved=true&pageToken={Uri.EscapeDataString(token)}"
                + "&fields=nextPageToken,newStartPageToken,changes(removed,fileId,file(id,name,size,createdTime,trashed))";
            using var document = await _api.SendJsonAsync(() => new HttpRequestMessage(HttpMethod.Get, url), cancellationToken).ConfigureAwait(false);
            if (document.RootElement.TryGetProperty("changes", out var changes))
            {
                foreach (var change in changes.EnumerateArray())
                    Apply(change);
            }

            if (document.RootElement.TryGetProperty("nextPageToken", out var next) && next.GetString() is { } more)
            {
                token = more;
                continue;
            }
            if (document.RootElement.TryGetProperty("newStartPageToken", out var fresh) && fresh.GetString() is { } start)
                token = start;
            _index.PageToken = token;
            return;
        }
    }

    private void Apply(JsonElement change)
    {
        var id = change.TryGetProperty("fileId", out var fileId) ? fileId.GetString() : null;
        var removed = change.TryGetProperty("removed", out var r) && r.ValueKind == JsonValueKind.True;
        if (change.TryGetProperty("file", out var element) && element.ValueKind == JsonValueKind.Object)
        {
            var trashed = element.TryGetProperty("trashed", out var t) && t.ValueKind == JsonValueKind.True;
            if (!removed && !trashed && DriveIndex.ReadFile(element) is { } file)
            {
                _index.Upsert(file);
                return;
            }
        }
        if (id is not null)
            _index.Remove(id);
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
        }
        _index.Remove(id);
    }

    /// <summary>
    /// Ids are chosen here, so a create whose reply was lost and is sent again meets the file it already made
    /// (a 409) instead of making a second one.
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

    private async Task<DriveFile> ExistingAsync(string id, CancellationToken cancellationToken)
    {
        using var document = await _api.SendJsonAsync(
            () => new HttpRequestMessage(HttpMethod.Get, $"{Files}/{Uri.EscapeDataString(id)}?fields={FileFields}"),
            cancellationToken).ConfigureAwait(false);
        return DriveIndex.ReadFile(document.RootElement) ?? throw new SyncTransportException(SyncTransportFailure.Transient, "Google Drive answered with no file.");
    }

    private static bool IsConflict(SyncTransportException ex) =>
        ex.Data[DriveApi.StatusKey] is 409;

    private async Task<DriveFile> CreateMultipartAsync(string id, string name, byte[] bytes, CancellationToken cancellationToken)
    {
        var metadata = JsonSerializer.Serialize(new { id, name, parents = new[] { "appDataFolder" } });
        try
        {
            using var document = await _api.SendJsonAsync(
                () =>
                {
                    var content = new MultipartContent("related", "mnemo-" + Guid.NewGuid().ToString("N"));
                    content.Add(new StringContent(metadata, Encoding.UTF8, "application/json"));
                    var media = new ByteArrayContent(bytes);
                    media.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
                    content.Add(media);
                    return new HttpRequestMessage(HttpMethod.Post, $"{Upload}?uploadType=multipart&fields={FileFields}") { Content = content };
                },
                cancellationToken,
                DriveApi.UploadTimeout).ConfigureAwait(false);
            return DriveIndex.ReadFile(document.RootElement) ?? throw new SyncTransportException(SyncTransportFailure.Transient, "Google Drive answered a create with no file.");
        }
        catch (SyncTransportException ex) when (IsConflict(ex))
        {
            return await ExistingAsync(id, cancellationToken).ConfigureAwait(false);
        }
    }

    private async Task<DriveFile> CreateResumableAsync(string id, string name, byte[] bytes, CancellationToken cancellationToken)
    {
        var metadata = JsonSerializer.Serialize(new { id, name, parents = new[] { "appDataFolder" } });
        try
        {
            using var start = await _api.SendAsync(
                () => new HttpRequestMessage(HttpMethod.Post, $"{Upload}?uploadType=resumable&fields={FileFields}")
                {
                    Content = new StringContent(metadata, Encoding.UTF8, "application/json"),
                },
                cancellationToken).ConfigureAwait(false);
            var session = start.Headers.Location ?? throw new SyncTransportException(SyncTransportFailure.Transient, "Google Drive gave no upload address.");

            using var document = await _api.SendJsonAsync(
                () =>
                {
                    var media = new ByteArrayContent(bytes);
                    media.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
                    return new HttpRequestMessage(HttpMethod.Put, session) { Content = media };
                },
                cancellationToken,
                DriveApi.UploadTimeout).ConfigureAwait(false);
            return DriveIndex.ReadFile(document.RootElement) ?? throw new SyncTransportException(SyncTransportFailure.Transient, "Google Drive answered an upload with no file.");
        }
        catch (SyncTransportException ex) when (IsConflict(ex))
        {
            return await ExistingAsync(id, cancellationToken).ConfigureAwait(false);
        }
    }
}
