using System.Net;
using System.Text.Json;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>The stand-in's uploads: multipart creates and resumable sessions.</summary>
public sealed partial class FakeDriveHandler
{
    private readonly Dictionary<string, Session> _sessions = new();

    private sealed class Session
    {
        public string Id { get; init; } = "";

        public string Name { get; init; } = "";

        public MemoryStream Received { get; } = new();

        public bool Expired { get; set; }

        public FakeFile? Done { get; set; }
    }

    /// <summary>Bytes received by upload sessions, to tell a resumed upload from one sent again in full.</summary>
    public long SessionBytes { get; private set; }

    /// <summary>Every new upload session is already expired, as when Drive keeps dropping them.</summary>
    public bool SessionsExpireAtOnce { get; set; }

    /// <summary>Every open upload session answers 404 from now on.</summary>
    public void ExpireSessions()
    {
        lock (_lock)
        {
            foreach (var session in _sessions.Values)
                session.Expired = true;
        }
    }

    private async Task<HttpResponseMessage> Upload(HttpRequestMessage request, System.Collections.Specialized.NameValueCollection query, string? body, CancellationToken cancellationToken)
    {
        if (query["uploadType"] == "multipart")
        {
            var parts = ((MultipartContent)request.Content!).ToList();
            var meta = JsonDocument.Parse(await parts[0].ReadAsStringAsync(cancellationToken).ConfigureAwait(false));
            var parent = meta.RootElement.GetProperty("parents")[0].GetString();
            if (parent != "appDataFolder")
                return Error(HttpStatusCode.BadRequest, "invalid", null);
            var content = await parts[1].ReadAsByteArrayAsync(cancellationToken).ConfigureAwait(false);
            return CreateWithId(meta.RootElement.GetProperty("id").GetString()!, meta.RootElement.GetProperty("name").GetString()!, content);
        }

        var started = JsonDocument.Parse(body!).RootElement;
        string session;
        lock (_lock)
        {
            session = "/upload/session/" + _nextId++;
            _sessions[session] = new Session
            {
                Id = started.GetProperty("id").GetString()!,
                Name = started.GetProperty("name").GetString()!,
                Expired = SessionsExpireAtOnce,
            };
        }
        var response = new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("") };
        response.Headers.Location = new Uri("https://www.googleapis.com" + session);
        return response;
    }

    /// <summary>
    /// A piece of a resumable upload, or a status question when the range is <c>bytes */total</c>.
    /// An unfinished session answers 308 with the range it holds, as Drive does.
    /// </summary>
    private async Task<HttpResponseMessage> PutSessionAsync(HttpRequestMessage request, string path, CancellationToken cancellationToken)
    {
        var bytes = await request.Content!.ReadAsByteArrayAsync(cancellationToken).ConfigureAwait(false);
        var range = request.Content.Headers.ContentRange;
        Session session;
        lock (_lock)
        {
            session = _sessions[path];
            if (session.Expired)
                return Error(HttpStatusCode.NotFound, "notFound", null);
            if (session.Done is { } done)
                return Created(done);
            SessionBytes += bytes.Length;
            long total = bytes.Length;
            if (range is null)
            {
                session.Received.SetLength(0);
                session.Received.Write(bytes);
            }
            else
            {
                total = range.Length ?? 0;
                if (range.From is { } from && from == session.Received.Length)
                    session.Received.Write(bytes);
            }
            if (session.Received.Length < total)
            {
                var incomplete = new HttpResponseMessage((HttpStatusCode)308) { Content = new StringContent("") };
                if (session.Received.Length > 0)
                    incomplete.Headers.TryAddWithoutValidation("Range", $"bytes=0-{session.Received.Length - 1}");
                return incomplete;
            }
        }

        var response = CreateWithId(session.Id, session.Name, session.Received.ToArray());
        lock (_lock)
            session.Done = _files.FirstOrDefault(f => f.Id == session.Id);
        return response;
    }
}
