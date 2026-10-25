using System.Globalization;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Mnemo.Core.Services.Sync;

namespace Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;

public sealed partial class GoogleDriveTransport
{
    private const string Upload = "https://www.googleapis.com/upload/drive/v3/files";
    private const int ResumableFrom = 4 * 1024 * 1024;
    private const int ResumeIncomplete = 308;
    private const int MaxSessionRestarts = 2;

    /// <summary>The size of each piece of a resumable upload. Drive wants a multiple of 256 KiB.</summary>
    internal int UploadChunkBytes { get; init; } = 8 * 1024 * 1024;

    private async Task<DriveFile> ExistingAsync(string id, CancellationToken cancellationToken)
    {
        using var document = await _api.SendJsonAsync(
            () => new HttpRequestMessage(HttpMethod.Get, $"{Files}/{Uri.EscapeDataString(id)}?fields={FileFields}"),
            cancellationToken).ConfigureAwait(false);
        return DriveIndex.ReadFile(document.RootElement) ?? throw new SyncTransportException(SyncTransportFailure.Transient, "Google Drive answered with no file.");
    }

    private static bool IsConflict(SyncTransportException ex) =>
        ex.Data[DriveApi.StatusKey] is 409;

    private static string Metadata(string id, string name) =>
        JsonSerializer.Serialize(new { id, name, parents = new[] { "appDataFolder" } });

    private async Task<DriveFile> CreateMultipartAsync(string id, string name, byte[] bytes, CancellationToken cancellationToken)
    {
        var metadata = Metadata(id, name);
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

    /// <summary>
    /// Sends a big object in pieces through one upload session. After a failure the session is asked
    /// how much it holds and the upload goes on from there. An expired session starts a new one.
    /// </summary>
    private async Task<DriveFile> CreateResumableAsync(string id, string name, byte[] bytes, CancellationToken cancellationToken)
    {
        var metadata = Metadata(id, name);
        try
        {
            for (var restart = 0; ; restart++)
            {
                using var start = await _api.SendAsync(
                    () => new HttpRequestMessage(HttpMethod.Post, $"{Upload}?uploadType=resumable&fields={FileFields}")
                    {
                        Content = new StringContent(metadata, Encoding.UTF8, "application/json"),
                    },
                    cancellationToken).ConfigureAwait(false);
                var session = start.Headers.Location ?? throw new SyncTransportException(SyncTransportFailure.Transient, "Google Drive gave no upload address.");
                try
                {
                    return await SendSessionAsync(session, bytes, cancellationToken).ConfigureAwait(false);
                }
                catch (SyncTransportException ex) when (ex.Failure == SyncTransportFailure.NotFound)
                {
                    // The session expired. The file id stays the same, so a new session cannot make a second copy.
                    // Sessions that keep expiring are a passing fault, never a missing object.
                    if (restart >= MaxSessionRestarts)
                        throw new SyncTransportException(SyncTransportFailure.Transient, "Google Drive kept closing the upload session.", inner: ex);
                }
            }
        }
        catch (SyncTransportException ex) when (IsConflict(ex))
        {
            return await ExistingAsync(id, cancellationToken).ConfigureAwait(false);
        }
    }

    private async Task<DriveFile> SendSessionAsync(Uri session, byte[] bytes, CancellationToken cancellationToken)
    {
        long offset = 0;
        var ask = false;
        var failures = 0;
        var waited = TimeSpan.Zero;
        while (true)
        {
            SyncTransportException failure;
            try
            {
                var asking = ask;
                using var response = await _api.SendOnceAsync(
                    () => asking ? StatusRequest(session, bytes.Length) : PieceRequest(session, bytes, offset),
                    cancellationToken,
                    DriveApi.UploadTimeout).ConfigureAwait(false);
                if (response.IsSuccessStatusCode)
                {
                    using var document = await DriveApi.ReadJsonAsync(response, cancellationToken).ConfigureAwait(false);
                    return DriveIndex.ReadFile(document.RootElement) ?? throw new SyncTransportException(SyncTransportFailure.Transient, "Google Drive answered an upload with no file.");
                }
                var received = ReceivedUpTo(response);
                if ((int)response.StatusCode == ResumeIncomplete && received < bytes.Length && (asking || received > offset))
                {
                    // Progress means the trouble passed, so the next one gets a full set of attempts.
                    if (received > offset)
                        failures = 0;
                    offset = received;
                    ask = false;
                    continue;
                }
                failure = (int)response.StatusCode == ResumeIncomplete
                    ? new SyncTransportException(SyncTransportFailure.Transient, "Google Drive did not take the next piece of an upload.")
                    : await DriveApi.ClassifyAsync(response, _time, cancellationToken).ConfigureAwait(false);
            }
            catch (SyncTransportException ex)
            {
                failure = ex;
            }

            if (failure.Failure == SyncTransportFailure.NotFound)
                throw failure;
            failures++;
            waited += await _api.BackOffAsync(failure, failures, waited, cancellationToken).ConfigureAwait(false);
            ask = true;
        }
    }

    private HttpRequestMessage PieceRequest(Uri session, byte[] bytes, long offset)
    {
        var length = (int)Math.Min(UploadChunkBytes, bytes.Length - offset);
        var media = new ByteArrayContent(bytes, (int)offset, length);
        media.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        media.Headers.ContentRange = new ContentRangeHeaderValue(offset, offset + length - 1, bytes.Length);
        return new HttpRequestMessage(HttpMethod.Put, session) { Content = media };
    }

    private static HttpRequestMessage StatusRequest(Uri session, long total)
    {
        var empty = new ByteArrayContent(Array.Empty<byte>());
        empty.Headers.ContentRange = new ContentRangeHeaderValue(total);
        return new HttpRequestMessage(HttpMethod.Put, session) { Content = empty };
    }

    /// <summary>How many bytes the session holds, from a Range header such as <c>bytes=0-1048575</c>. None means zero.</summary>
    private static long ReceivedUpTo(HttpResponseMessage response)
    {
        if (!response.Headers.TryGetValues("Range", out var values))
            return 0;
        var range = values.FirstOrDefault() ?? "";
        var dash = range.LastIndexOf('-');
        return dash >= 0 && long.TryParse(range.AsSpan(dash + 1), NumberStyles.None, CultureInfo.InvariantCulture, out var last) ? last + 1 : 0;
    }
}
