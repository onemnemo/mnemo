using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Web;
using Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>
/// A stand-in for the Drive v3 REST surface the transport uses. Answers carry the field names and
/// status codes Drive documents for files.list, files.create, changes.list and its error bodies.
/// It also keeps its own state, so tests can run whole sync scenarios against it.
/// </summary>
public sealed class FakeDriveHandler : HttpMessageHandler
{
    private readonly object _lock = new();
    private readonly List<FakeFile> _files = new();
    private readonly List<(string FileId, bool Removed)> _changes = new();
    private readonly Dictionary<string, (string Id, string Name)> _sessions = new();
    private readonly Queue<Func<HttpRequestMessage, HttpResponseMessage?>> _faults = new();
    private readonly List<(Func<HttpRequestMessage, bool> Match, HttpStatusCode Status, string? Reason)> _conditional = new();
    private int _nextId = 1;
    private long _clock = 1;

    public sealed class FakeFile
    {
        public string Id { get; init; } = "";

        public string Name { get; init; } = "";

        public byte[] Content { get; init; } = Array.Empty<byte>();

        public long Created { get; init; }

        public bool Trashed { get; set; }
    }

    public List<string> Requests { get; } = new();

    /// <summary>The bearer token of each request, in order.</summary>
    public List<string?> Tokens { get; } = new();

    public int PageSize { get; set; } = 1000;

    /// <summary>Every answer is HTML, as a captive portal would give.</summary>
    public bool NotJson { get; set; }

    /// <summary>Runs after a create is stored and before it is answered, to stage a racing writer.</summary>
    public Action<FakeFile>? OnCreated { get; set; }

    public IReadOnlyList<FakeFile> Live
    {
        get
        {
            lock (_lock)
                return _files.Where(f => !f.Trashed).ToList();
        }
    }

    public int Count(string fragment)
    {
        lock (_lock)
            return Requests.Count(r => r.Contains(fragment, StringComparison.Ordinal));
    }

    /// <summary>The next requests get this answer instead of the normal one.</summary>
    public void Fail(int times, HttpStatusCode status, string? reason = null, TimeSpan? retryAfter = null)
    {
        for (var i = 0; i < times; i++)
            _faults.Enqueue(_ => Error(status, reason, retryAfter));
    }

    /// <summary>The next request that matches gets this answer instead of the normal one.</summary>
    public void FailWhen(Func<HttpRequestMessage, bool> match, HttpStatusCode status, string? reason = null)
    {
        lock (_lock)
            _conditional.Add((match, status, reason));
    }

    /// <summary>Empties the drive as signing in to another account would.</summary>
    public void Clear()
    {
        lock (_lock)
        {
            _files.Clear();
            _changes.Clear();
        }
    }

    public FakeFile AddForeign(string name, byte[] content, long? created = null) => Add(name, content, created);

    private FakeFile Add(string name, byte[] content, long? created = null, string? id = null)
    {
        lock (_lock)
        {
            var file = new FakeFile { Id = id ?? "file" + _nextId++, Name = name, Content = content, Created = created ?? _clock++ };
            _files.Add(file);
            _changes.Add((file.Id, false));
            return file;
        }
    }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var path = request.RequestUri!.AbsolutePath;
        var query = HttpUtility.ParseQueryString(request.RequestUri.Query);
        string? body = null;
        if (request.Content is not null and not MultipartContent)
            body = await request.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);

        lock (_lock)
        {
            Requests.Add(request.Method + " " + path + request.RequestUri.Query);
            Tokens.Add(request.Headers.Authorization?.Parameter);
            if (!string.Equals(request.Headers.Authorization?.Scheme, "Bearer", StringComparison.Ordinal))
                return Error(HttpStatusCode.Unauthorized, null, null);
            var hit = _conditional.FindIndex(c => c.Match(request));
            if (hit >= 0)
            {
                var (_, status, reason) = _conditional[hit];
                _conditional.RemoveAt(hit);
                return Error(status, reason, null);
            }
            if (_faults.Count > 0 && _faults.Dequeue()(request) is { } fault)
                return fault;
        }

        if (NotJson)
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("<html>sign in to the wifi</html>", Encoding.UTF8, "text/html") };
        if (path == "/drive/v3/changes/startPageToken")
            return Json(new { startPageToken = ChangeCount().ToString() });
        if (path == "/drive/v3/changes")
            return Changes(query);
        if (path == "/drive/v3/files" && request.Method == HttpMethod.Get)
            return ListFiles(query);
        if (path == "/drive/v3/files/generateIds")
            return GenerateIds(query);
        if (path == "/upload/drive/v3/files" && request.Method == HttpMethod.Post)
            return await Upload(request, query, body, cancellationToken).ConfigureAwait(false);
        if (path.StartsWith("/upload/session/", StringComparison.Ordinal) && request.Method == HttpMethod.Put)
        {
            var bytes = await request.Content!.ReadAsByteArrayAsync(cancellationToken).ConfigureAwait(false);
            (string Id, string Name) session;
            lock (_lock)
                session = _sessions[path];
            return CreateWithId(session.Id, session.Name, bytes);
        }

        var match = Regex.Match(path, "^/drive/v3/files/([^/]+)$");
        if (match.Success)
        {
            var id = Uri.UnescapeDataString(match.Groups[1].Value);
            lock (_lock)
            {
                var file = _files.FirstOrDefault(f => f.Id == id && !f.Trashed);
                if (file is null)
                    return Error(HttpStatusCode.NotFound, "notFound", null);
                if (request.Method == HttpMethod.Delete)
                {
                    file.Trashed = true;
                    _changes.Add((file.Id, true));
                    return new HttpResponseMessage(HttpStatusCode.NoContent);
                }
                return query["alt"] == "media"
                    ? new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(file.Content) }
                    : Created(file);
            }
        }
        return Error(HttpStatusCode.NotFound, "notFound", null);
    }

    private int ChangeCount()
    {
        lock (_lock)
            return _changes.Count;
    }

    private HttpResponseMessage Changes(System.Collections.Specialized.NameValueCollection query)
    {
        if (!int.TryParse(query["pageToken"], out var from) || from < 0 || from > ChangeCount())
            return Error(HttpStatusCode.BadRequest, "invalid", null);

        lock (_lock)
        {
            var page = _changes.Skip(from).Take(PageSize).ToList();
            var items = page.Select(c =>
            {
                var file = _files.First(f => f.Id == c.FileId);
                return new
                {
                    removed = c.Removed,
                    fileId = c.FileId,
                    file = c.Removed ? null : new { id = file.Id, name = file.Name, size = file.Content.Length.ToString(), createdTime = Time(file.Created), trashed = false },
                };
            }).ToList();
            var end = from + page.Count;
            return end < _changes.Count
                ? Json(new { nextPageToken = end.ToString(), changes = items })
                : Json(new { newStartPageToken = end.ToString(), changes = items });
        }
    }

    private HttpResponseMessage ListFiles(System.Collections.Specialized.NameValueCollection query)
    {
        var q = query["q"] ?? "";
        var exactQuery = q;
        var exact = Regex.Match(q, @"^name = '((?:[^'\\]|\\.)*)' and trashed = false$");
        if (!exact.Success && exactQuery != "trashed = false")
            return Error(HttpStatusCode.BadRequest, "invalid", null);
        lock (_lock)
        {
            IEnumerable<FakeFile> found = _files.Where(f => !f.Trashed);
            if (exact.Success)
            {
                var name = exact.Groups[1].Value.Replace("\\'", "'", StringComparison.Ordinal).Replace("\\\\", "\\", StringComparison.Ordinal);
                found = found.Where(f => f.Name == name);
            }
            var all = found.OrderBy(f => f.Created).ToList();
            var skip = int.TryParse(query["pageToken"], out var offset) ? offset : 0;
            var page = all.Skip(skip).Take(PageSize).ToList();
            var items = page.Select(f => new { id = f.Id, name = f.Name, size = f.Content.Length.ToString(), createdTime = Time(f.Created) }).ToList();
            return skip + page.Count < all.Count
                ? Json(new { nextPageToken = (skip + page.Count).ToString(), files = items })
                : Json(new { files = items });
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
            _sessions[session] = (started.GetProperty("id").GetString()!, started.GetProperty("name").GetString()!);
        }
        var response = new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("") };
        response.Headers.Location = new Uri("https://www.googleapis.com" + session);
        return response;
    }

    private HttpResponseMessage CreateWithId(string id, string name, byte[] content)
    {
        FakeFile created;
        lock (_lock)
        {
            if (_files.Any(f => f.Id == id))
                return Error(HttpStatusCode.Conflict, "alreadyExists", null);
            created = Add(name, content, null, id);
        }
        OnCreated?.Invoke(created);
        return Created(created);
    }

    private HttpResponseMessage GenerateIds(System.Collections.Specialized.NameValueCollection query)
    {
        if (query["space"] != "appDataFolder")
            return Error(HttpStatusCode.BadRequest, "invalid", null);
        var count = int.TryParse(query["count"], out var n) ? n : 1;
        lock (_lock)
            return Json(new { kind = "drive#generatedIds", space = "appDataFolder", ids = Enumerable.Range(0, count).Select(_ => "gen" + _nextId++).ToList() });
    }

    private static string Time(long created) => new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero).AddSeconds(created).ToString("yyyy-MM-ddTHH:mm:ss.fffZ");

    private static HttpResponseMessage Created(FakeFile file) =>
        Json(new { id = file.Id, name = file.Name, size = file.Content.Length.ToString(), createdTime = Time(file.Created) });

    private static HttpResponseMessage Json(object value) =>
        new(HttpStatusCode.OK) { Content = new StringContent(JsonSerializer.Serialize(value), Encoding.UTF8, "application/json") };

    private static HttpResponseMessage Error(HttpStatusCode status, string? reason, TimeSpan? retryAfter)
    {
        var json = JsonSerializer.Serialize(new
        {
            error = new
            {
                code = (int)status,
                message = "fake",
                errors = reason is null ? Array.Empty<object>() : new object[] { new { domain = "global", reason, message = "fake" } },
            },
        });
        var response = new HttpResponseMessage(status) { Content = new StringContent(json, Encoding.UTF8, "application/json") };
        if (retryAfter is { } wait)
            response.Headers.RetryAfter = new RetryConditionHeaderValue(wait);
        return response;
    }
}

/// <summary>A token source that hands out a fixed token and counts forced refreshes.</summary>
public sealed class FakeTokenSource : IGoogleTokenSource
{
    public int Refreshes { get; private set; }

    public Task<string> GetAccessTokenAsync(bool forceRefresh, CancellationToken cancellationToken)
    {
        if (forceRefresh)
            Refreshes++;
        return Task.FromResult("test-token-" + Refreshes);
    }
}
