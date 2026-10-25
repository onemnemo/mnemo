using System.Text.Json;
using Mnemo.Core.Services.Sync;

namespace Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;

public sealed partial class GoogleDriveTransport
{
    private const string Changes = "https://www.googleapis.com/drive/v3/changes";
    private const string About = "https://www.googleapis.com/drive/v3/about";
    private const string CachePrefix = "google-drive-index/";

    private static readonly TimeSpan RefreshEvery = TimeSpan.FromSeconds(2);
    private static readonly TimeSpan SaveEvery = TimeSpan.FromSeconds(10);

    /// <summary>How long a file of this device stays listed while no walk or feed shows it. Generous for clock skew.</summary>
    private static readonly TimeSpan PinLimit = TimeSpan.FromMinutes(10);

    private DateTimeOffset _refreshed;
    private bool _restoreTried;
    private string? _account;
    private bool _accountKnown;
    private long _savedVersion = -1;
    private DateTimeOffset? _savedAt;

    private void ForgetAccount()
    {
        _refreshed = default;
        _restoreTried = false;
        _account = null;
        _accountKnown = false;
        _savedVersion = -1;
        _savedAt = null;
    }

    private async Task RefreshAsync(CancellationToken cancellationToken)
    {
        var now = _time.GetUtcNow();
        if (_index.Loaded && now - _refreshed < RefreshEvery)
            return;

        if (!_index.Loaded && !_restoreTried)
        {
            await RestoreAsync(cancellationToken).ConfigureAwait(false);
            _restoreTried = true;
        }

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
            catch (SyncTransportException ex) when (IsDriveRefusal(ex) && (ex.Failure == SyncTransportFailure.NotFound || ex.Data.Contains(DriveApi.RejectedKey)))
            {
                // A page token Drive no longer knows, so the index is read again from scratch.
                _index.Clear();
                await DiscardCacheAsync(cancellationToken).ConfigureAwait(false);
                await LoadAsync(cancellationToken).ConfigureAwait(false);
            }
        }
        _refreshed = _time.GetUtcNow();
        await SaveCacheAsync(cancellationToken).ConfigureAwait(false);
    }

    private async Task LoadAsync(CancellationToken cancellationToken)
    {
        // The token comes first, so a file created while the walk runs shows up in the next feed read.
        using var start = await _api.SendJsonAsync(
            () => new HttpRequestMessage(HttpMethod.Get, $"{Changes}/startPageToken"), cancellationToken).ConfigureAwait(false);
        var token = start.RootElement.GetProperty("startPageToken").GetString()!;
        _index.Clear();
        var walked = new HashSet<string>(StringComparer.Ordinal);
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
                    {
                        _index.Upsert(file);
                        walked.Add(file.Id);
                    }
                }
            }
            page = document.RootElement.TryGetProperty("nextPageToken", out var next) ? next.GetString() : null;
        }
        while (page is not null);
        _index.ReleasePins(walked, _time.GetUtcNow() - PinLimit);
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
                _index.Settle(file.Id);
                return;
            }
        }
        if (id is not null)
            _index.Remove(id);
    }

    /// <summary>
    /// The Drive user the cache entry belongs to, so an index is never read for another account.
    /// Null when there is no cache, or the account cannot say who it is.
    /// </summary>
    private async Task<string?> AccountAsync(CancellationToken cancellationToken)
    {
        if (_cache is null)
            return null;
        if (_accountKnown)
            return _account;
        try
        {
            using var document = await _api.SendJsonAsync(
                () => new HttpRequestMessage(HttpMethod.Get, $"{About}?fields=user(permissionId)"), cancellationToken).ConfigureAwait(false);
            if (document.RootElement.TryGetProperty("user", out var user)
                && user.TryGetProperty("permissionId", out var id)
                && id.GetString() is { Length: > 0 } text)
            {
                _account = text;
                _accountKnown = true;
            }
            return _account;
        }
        catch (SyncTransportException ex) when (IsDriveRefusal(ex) && ex.Data.Contains(DriveApi.RejectedKey))
        {
            // Without a stable account id a cache could be read for the wrong account, so this time there is none.
            return null;
        }
    }

    /// <summary>A failure Drive itself answered with, as opposed to the sign-in or the network.</summary>
    private static bool IsDriveRefusal(SyncTransportException ex) => ex.Data.Contains(DriveApi.StatusKey);

    /// <summary>Loads the cached index and feed position, so this start reads the feed instead of walking the folder.</summary>
    private async Task RestoreAsync(CancellationToken cancellationToken)
    {
        if (await AccountAsync(cancellationToken).ConfigureAwait(false) is not { } account)
            return;
        string? text;
        try
        {
            text = await _cache!.GetAsync(CachePrefix + account, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // An unreadable cache costs one walk of the folder, nothing more.
            return;
        }
        if (text is not null && _index.TryRestore(text, account))
            _savedVersion = _index.Version;
    }

    private async Task DiscardCacheAsync(CancellationToken cancellationToken)
    {
        if (_cache is null || await AccountAsync(cancellationToken).ConfigureAwait(false) is not { } account)
            return;
        _savedVersion = -1;
        _savedAt = null;
        try
        {
            await _cache.DeleteAsync(CachePrefix + account, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // The next save replaces the entry anyway, and a stale token is only ever tried once.
            return;
        }
    }

    /// <summary>Writes the index to the cache when it changed, at most every few seconds.</summary>
    private async Task SaveCacheAsync(CancellationToken cancellationToken)
    {
        if (_cache is null || !_index.Loaded || _index.Version == _savedVersion)
            return;
        var now = _time.GetUtcNow();
        if (_savedAt is { } last && now - last < SaveEvery)
            return;
        _savedAt = now;
        if (await AccountAsync(cancellationToken).ConfigureAwait(false) is not { } account)
            return;

        var version = _index.Version;
        try
        {
            await _cache.SetAsync(CachePrefix + account, _index.Snapshot(account), cancellationToken).ConfigureAwait(false);
            _savedVersion = version;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // The saved copy stays behind and the feed brings it level on the next start. A later save tries again.
            _savedVersion = -1;
        }
    }
}
