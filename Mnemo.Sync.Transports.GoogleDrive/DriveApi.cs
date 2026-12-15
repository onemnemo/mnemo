using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using Mnemo.Sync;
using Mnemo.Sync.Engine;

namespace Mnemo.Sync.Transports.GoogleDrive;

/// <summary>
/// Sends Drive requests with a bearer token. A 401 refreshes the token once. Rate limits and server errors are
/// retried after a wait, the one in Retry-After when there is one. Any other failure is classified for the engine.
/// </summary>
internal sealed class DriveApi
{
    /// <summary>Marks a client error that retrying cannot fix.</summary>
    internal const string RejectedKey = "rejected";

    /// <summary>
    /// Marks a refusal from the sign-in endpoint. Retrying cannot fix it and it says nothing about Drive.
    /// </summary>
    internal const string SignInRejectedKey = "signInRejected";

    /// <summary>Carries the HTTP status of a classified failure.</summary>
    internal const string StatusKey = "status";

    internal static readonly TimeSpan DefaultTimeout = TimeSpan.FromSeconds(60);

    internal static readonly TimeSpan UploadTimeout = TimeSpan.FromMinutes(10);

    internal const int MaxAttempts = 5;

    private static readonly TimeSpan MaxBackoff = TimeSpan.FromSeconds(60);

    private static readonly TimeSpan TokenFetchFloor = TimeSpan.FromMilliseconds(2);

    /// <summary>
    /// The most one request waits across its retries. When Drive asks for a longer wait the request fails and the
    /// engine schedules the next run after it.
    /// </summary>
    internal static readonly TimeSpan MaxTotalWait = TimeSpan.FromMinutes(5);

    private readonly HttpClient _http;
    private readonly IGoogleTokenSource _tokens;
    private readonly TimeProvider _time;
    private readonly Func<TimeSpan, CancellationToken, Task> _delay;

    public DriveApi(HttpClient http, IGoogleTokenSource tokens, TimeProvider time, Func<TimeSpan, CancellationToken, Task>? delay = null)
    {
        _http = http;
        _tokens = tokens;
        _time = time;
        _delay = delay ?? Task.Delay;
    }

    /// <summary>Requests and waits since the last <see cref="TakeUsage"/>.</summary>
    private SyncTally _usage = new();

    public SyncTally TakeUsage() => Interlocked.Exchange(ref _usage, new SyncTally());

    /// <summary>A fixed wait. It is counted under <paramref name="reason"/> with the time asked for.</summary>
    public Task DelayAsync(TimeSpan wait, CancellationToken cancellationToken, string reason = "wait.lag")
    {
        _usage.Add(reason, wait);
        return _delay(wait, cancellationToken);
    }

    /// <summary>The kind of Drive call for the usage count.</summary>
    internal static string CallName(HttpRequestMessage request)
    {
        var uri = request.RequestUri;
        var path = uri?.AbsolutePath ?? "";
        var query = uri?.Query ?? "";
        if (path.EndsWith("/changes/startPageToken", StringComparison.Ordinal))
            return "changes.start";
        if (path.EndsWith("/changes", StringComparison.Ordinal))
            return "changes.list";
        if (path.EndsWith("/about", StringComparison.Ordinal))
            return "about";
        if (path.EndsWith("/files/generateIds", StringComparison.Ordinal))
            return "files.generateIds";
        if (path.StartsWith("/upload/", StringComparison.Ordinal))
        {
            if (request.Method == HttpMethod.Put)
                return "upload.piece";
            return query.Contains("uploadType=resumable", StringComparison.Ordinal) ? "upload.session" : "files.create";
        }
        if (path.EndsWith("/files", StringComparison.Ordinal))
            return query.Contains("name%20%3D", StringComparison.Ordinal) ? "files.lookup" : "files.walk";
        if (request.Method == HttpMethod.Delete)
            return "files.delete";
        return query.Contains("alt=media", StringComparison.Ordinal) ? "files.download" : "files.get";
    }

    /// <summary>
    /// Sends a request and returns the successful response. The request is built again for each attempt. Each attempt
    /// has its own time limit because no single limit fits both a listing and a 30 MB upload.
    /// </summary>
    public async Task<HttpResponseMessage> SendAsync(Func<HttpRequestMessage> build, CancellationToken cancellationToken, TimeSpan? timeout = null)
    {
        var waited = TimeSpan.Zero;
        for (var attempt = 1; ; attempt++)
        {
            SyncTransportException failure;
            try
            {
                var response = await SendOnceAsync(build, cancellationToken, timeout).ConfigureAwait(false);
                if (response.IsSuccessStatusCode)
                    return response;
                using (response)
                    failure = await ClassifyAsync(response, _time, cancellationToken).ConfigureAwait(false);
            }
            catch (SyncTransportException ex)
            {
                failure = ex;
            }

            waited += await BackOffAsync(failure, attempt, waited, cancellationToken).ConfigureAwait(false);
        }
    }

    /// <summary>
    /// Waits before the next attempt and returns how long. Throws <paramref name="failure"/> when it cannot be
    /// retried, no attempts are left or the wait would pass <see cref="MaxTotalWait"/>.
    /// </summary>
    public async Task<TimeSpan> BackOffAsync(SyncTransportException failure, int attempt, TimeSpan waited, CancellationToken cancellationToken)
    {
        if (!IsRetryable(failure) || attempt >= MaxAttempts)
            throw failure;
        var wait = WaitFor(failure.RetryAfter, attempt);
        if (waited + wait > MaxTotalWait)
            throw failure;
        await DelayAsync(wait, cancellationToken, failure.RetryAfter is null ? "wait.backoff" : "wait.retryAfter").ConfigureAwait(false);
        return wait;
    }

    /// <summary>
    /// One attempt that returns the response with any status. A 401 refreshes the token and tries once more. A
    /// network failure, a timeout and a failed token fetch throw a classified exception.
    /// </summary>
    public async Task<HttpResponseMessage> SendOnceAsync(Func<HttpRequestMessage> build, CancellationToken cancellationToken, TimeSpan? timeout = null)
    {
        var refresh = false;
        while (true)
        {
            var tokenWatch = Stopwatch.StartNew();
            var token = await _tokens.GetAccessTokenAsync(refresh, cancellationToken).ConfigureAwait(false);
            // A cached token takes microseconds. Anything slower was a refresh or a secret read.
            if (refresh || tokenWatch.Elapsed > TokenFetchFloor)
                _usage.Add(refresh ? "token.refresh" : "token.fetch", tokenWatch.Elapsed);
            using var request = build();
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

            HttpResponseMessage response;
            using (var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken))
            {
                limit.CancelAfter(timeout ?? DefaultTimeout);
                var watch = Stopwatch.StartNew();
                HttpResponseMessage? sent = null;
                try
                {
                    response = sent = await _http.SendAsync(request, limit.Token).ConfigureAwait(false);
                }
                catch (HttpRequestException ex)
                {
                    throw new SyncTransportException(SyncTransportFailure.Transient, "Google Drive could not be reached.", inner: ex);
                }
                catch (OperationCanceledException ex) when (!cancellationToken.IsCancellationRequested)
                {
                    throw new SyncTransportException(SyncTransportFailure.Transient, "Google Drive did not answer in time.", inner: ex);
                }
                finally
                {
                    _usage.Add(
                        CallName(request) + (sent is null || sent.IsSuccessStatusCode ? "" : "." + (int)sent.StatusCode),
                        watch.Elapsed,
                        (request.Content?.Headers.ContentLength ?? 0) + (sent?.Content.Headers.ContentLength ?? 0));
                }
            }

            if (response.StatusCode != HttpStatusCode.Unauthorized || refresh)
                return response;
            response.Dispose();
            refresh = true;
        }
    }

    public async Task<JsonDocument> SendJsonAsync(Func<HttpRequestMessage> build, CancellationToken cancellationToken, TimeSpan? timeout = null)
    {
        using var response = await SendAsync(build, cancellationToken, timeout).ConfigureAwait(false);
        return await ReadJsonAsync(response, cancellationToken).ConfigureAwait(false);
    }

    public static async Task<JsonDocument> ReadJsonAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        try
        {
            return await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false), cancellationToken: cancellationToken).ConfigureAwait(false);
        }
        catch (JsonException ex)
        {
            throw new SyncTransportException(SyncTransportFailure.Transient, "Google Drive answered with something that is not JSON.", inner: ex);
        }
    }

    internal static bool IsRetryable(SyncTransportException failure) =>
        failure.Failure == SyncTransportFailure.RateLimited
        || (failure.Failure == SyncTransportFailure.Transient && !failure.Data.Contains(RejectedKey) && !failure.Data.Contains(SignInRejectedKey));

    /// <summary>The wait Drive asked for. A growing wait of at most a minute when it asked for none.</summary>
    internal static TimeSpan WaitFor(TimeSpan? retryAfter, int attempt)
    {
        if (retryAfter is { } asked)
            return asked;
        var backoff = TimeSpan.FromMilliseconds(500 * Math.Pow(2, attempt - 1));
        var jitter = TimeSpan.FromMilliseconds(Random.Shared.Next(0, 250));
        var wait = backoff + jitter;
        return wait > MaxBackoff ? MaxBackoff : wait;
    }

    internal static async Task<SyncTransportException> ClassifyAsync(HttpResponseMessage response, TimeProvider time, CancellationToken cancellationToken)
    {
        var status = (int)response.StatusCode;
        var retryAfter = ReadRetryAfter(response, time);
        var reason = await ReadReasonAsync(response, cancellationToken).ConfigureAwait(false);

        var failure = Classify(status, reason, retryAfter);
        failure.Data[StatusKey] = status;
        return failure;
    }

    private static SyncTransportException Classify(int status, string? reason, TimeSpan? retryAfter)
    {
        if (reason is "storageQuotaExceeded")
            return new SyncTransportException(SyncTransportFailure.QuotaExceeded, "Google Drive is full.");
        if (status == 401)
            return new SyncTransportException(SyncTransportFailure.Unauthorized, "Google Drive refused the sign-in.");
        if (status is 404 or 410)
            return new SyncTransportException(SyncTransportFailure.NotFound, "Google Drive has no such file.");
        if (status == 413)
            return new SyncTransportException(SyncTransportFailure.TooLarge, "Google Drive refused an object as too large.");
        if (status == 429 || reason is "rateLimitExceeded" or "userRateLimitExceeded" or "sharingRateLimitExceeded" or "dailyLimitExceeded")
            return new SyncTransportException(SyncTransportFailure.RateLimited, "Google Drive asked to slow down.", retryAfter);
        if (status == 403 && reason is "insufficientPermissions" or "authError" or "insufficientScopes")
            return new SyncTransportException(SyncTransportFailure.Unauthorized, "Google Drive does not allow this app to do that.");
        if (status >= 500)
            return new SyncTransportException(SyncTransportFailure.Transient, $"Google Drive failed with {status}.", retryAfter);

        var rejected = new SyncTransportException(SyncTransportFailure.Transient, $"Google Drive rejected a request with {status}{(reason is null ? "" : " (" + reason + ")")}.");
        rejected.Data[RejectedKey] = true;
        return rejected;
    }

    private static TimeSpan? ReadRetryAfter(HttpResponseMessage response, TimeProvider time)
    {
        var header = response.Headers.RetryAfter;
        if (header?.Delta is { } delta)
            return delta;
        if (header?.Date is { } date)
        {
            var wait = date - time.GetUtcNow();
            return wait > TimeSpan.Zero ? wait : TimeSpan.Zero;
        }
        return null;
    }

    private static async Task<string?> ReadReasonAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        try
        {
            using var document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false), cancellationToken: cancellationToken).ConfigureAwait(false);
            return document.RootElement.TryGetProperty("error", out var error)
                && error.TryGetProperty("errors", out var errors)
                && errors.ValueKind == JsonValueKind.Array
                && errors.GetArrayLength() > 0
                && errors[0].TryGetProperty("reason", out var reason)
                    ? reason.GetString()
                    : null;
        }
        catch (JsonException)
        {
            // An error body that is not JSON carries no reason. The status alone classifies it.
            return null;
        }
    }

    internal static string Quote(string value) =>
        "'" + value.Replace("\\", "\\\\", StringComparison.Ordinal).Replace("'", "\\'", StringComparison.Ordinal) + "'";
}
