using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using Mnemo.Core.Services.Sync;

namespace Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;

/// <summary>
/// Sends Drive requests with a bearer token. A 401 refreshes the token once, rate limits and server
/// errors back off and retry (honouring Retry-After), and everything else is classified for the engine.
/// </summary>
internal sealed class DriveApi
{
    /// <summary>Marks a client error that retrying cannot fix.</summary>
    internal const string RejectedKey = "rejected";

    /// <summary>Carries the HTTP status of a classified failure.</summary>
    internal const string StatusKey = "status";

    internal static readonly TimeSpan DefaultTimeout = TimeSpan.FromSeconds(60);

    internal static readonly TimeSpan UploadTimeout = TimeSpan.FromMinutes(10);

    private const int MaxAttempts = 5;
    private static readonly TimeSpan MaxWait = TimeSpan.FromSeconds(60);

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

    /// <summary>
    /// Sends a request built fresh for each attempt and returns the successful response. Each attempt
    /// has its own time limit, because the shared HttpClient limit cannot suit both a listing and a 30 MB upload.
    /// </summary>
    public async Task<HttpResponseMessage> SendAsync(Func<HttpRequestMessage> build, CancellationToken cancellationToken, TimeSpan? timeout = null)
    {
        var refreshed = false;
        for (var attempt = 1; ; attempt++)
        {
            var token = await _tokens.GetAccessTokenAsync(false, cancellationToken).ConfigureAwait(false);
            using var request = build();
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

            HttpResponseMessage? response = null;
            SyncTransportException? failure = null;
            using (var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken))
            {
                limit.CancelAfter(timeout ?? DefaultTimeout);
                try
                {
                    response = await _http.SendAsync(request, limit.Token).ConfigureAwait(false);
                }
                catch (HttpRequestException ex)
                {
                    failure = new SyncTransportException(SyncTransportFailure.Transient, "Google Drive could not be reached.", inner: ex);
                }
                catch (OperationCanceledException ex) when (!cancellationToken.IsCancellationRequested)
                {
                    failure = new SyncTransportException(SyncTransportFailure.Transient, "Google Drive did not answer in time.", inner: ex);
                }
            }

            if (response is not null)
            {
                if (response.IsSuccessStatusCode)
                    return response;

                if (response.StatusCode == HttpStatusCode.Unauthorized && !refreshed)
                {
                    refreshed = true;
                    response.Dispose();
                    await _tokens.GetAccessTokenAsync(true, cancellationToken).ConfigureAwait(false);
                    attempt--;
                    continue;
                }

                using (response)
                    failure = await ClassifyAsync(response, _time, cancellationToken).ConfigureAwait(false);
            }

            var retryable = failure!.Failure == SyncTransportFailure.RateLimited
                || (failure.Failure == SyncTransportFailure.Transient && !failure.Data.Contains(RejectedKey));
            if (!retryable || attempt >= MaxAttempts)
                throw failure;

            await _delay(WaitFor(failure.RetryAfter, attempt), cancellationToken).ConfigureAwait(false);
        }
    }

    public async Task<JsonDocument> SendJsonAsync(Func<HttpRequestMessage> build, CancellationToken cancellationToken, TimeSpan? timeout = null)
    {
        using var response = await SendAsync(build, cancellationToken, timeout).ConfigureAwait(false);
        try
        {
            return await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false), cancellationToken: cancellationToken).ConfigureAwait(false);
        }
        catch (JsonException ex)
        {
            throw new SyncTransportException(SyncTransportFailure.Transient, "Google Drive answered with something that is not JSON.", inner: ex);
        }
    }

    internal static TimeSpan WaitFor(TimeSpan? retryAfter, int attempt)
    {
        if (retryAfter is { } asked)
            return asked > MaxWait ? MaxWait : asked;
        var backoff = TimeSpan.FromMilliseconds(500 * Math.Pow(2, attempt - 1));
        var jitter = TimeSpan.FromMilliseconds(Random.Shared.Next(0, 250));
        var wait = backoff + jitter;
        return wait > MaxWait ? MaxWait : wait;
    }

    private static async Task<SyncTransportException> ClassifyAsync(HttpResponseMessage response, TimeProvider time, CancellationToken cancellationToken)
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
            if (document.RootElement.TryGetProperty("error", out var error)
                && error.TryGetProperty("errors", out var errors)
                && errors.ValueKind == JsonValueKind.Array
                && errors.GetArrayLength() > 0
                && errors[0].TryGetProperty("reason", out var reason))
                return reason.GetString();
        }
        catch (JsonException)
        {
        }
        return null;
    }

    internal static string Quote(string value) =>
        "'" + value.Replace("\\", "\\\\", StringComparison.Ordinal).Replace("'", "\\'", StringComparison.Ordinal) + "'";
}
