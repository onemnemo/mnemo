using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Mnemo.Core.Services.Sync;

namespace Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;

/// <summary>Hands out access tokens for the Drive transport.</summary>
public interface IGoogleTokenSource
{
    /// <summary>The cached token while it is valid. <paramref name="forceRefresh"/> drops it first, after a 401.</summary>
    Task<string> GetAccessTokenAsync(bool forceRefresh, CancellationToken cancellationToken);
}

public static class GoogleSecretKeys
{
    public const string RefreshToken = "sync.google.refresh-token";
}

internal sealed record GoogleTokenResponse(
    [property: JsonPropertyName("access_token")] string? AccessToken,
    [property: JsonPropertyName("expires_in")] int ExpiresIn,
    [property: JsonPropertyName("refresh_token")] string? RefreshToken,
    [property: JsonPropertyName("scope")] string? Scope = null)
{
    // The generated text would print both tokens.
    public override string ToString() => nameof(GoogleTokenResponse);
}

/// <summary>Keeps the refresh token in the secret store and trades it for short-lived access tokens.</summary>
public sealed class GoogleTokenSource : IGoogleTokenSource
{
    private static readonly TimeSpan Margin = TimeSpan.FromMinutes(1);
    private static readonly TimeSpan RequestTimeout = TimeSpan.FromSeconds(30);

    private readonly HttpClient _http;
    private readonly GoogleOAuthClient _client;
    private readonly ISecretStore _secrets;
    private readonly TimeProvider _time;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private string? _token;
    private DateTimeOffset _expires;
    private string? _unsaved;

    public GoogleTokenSource(HttpClient http, GoogleOAuthClient client, ISecretStore secrets, TimeProvider time)
    {
        _http = http;
        _client = client;
        _secrets = secrets;
        _time = time;
    }

    public async Task<string> GetAccessTokenAsync(bool forceRefresh, CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            if (!forceRefresh && _token is not null && _time.GetUtcNow() < _expires - Margin)
                return _token;

            var refresh = _unsaved;
            if (refresh is not null)
            {
                await StoreRotatedAsync(refresh, cancellationToken).ConfigureAwait(false);
            }
            else
            {
                try
                {
                    refresh = await _secrets.GetAsync(GoogleSecretKeys.RefreshToken, cancellationToken).ConfigureAwait(false);
                }
                catch (IOException ex)
                {
                    throw new SyncTransportException(SyncTransportFailure.Transient, "The stored sign-in could not be read.", inner: ex);
                }
            }

            if (refresh is null)
            {
                _token = null;
                throw new SyncTransportException(SyncTransportFailure.Unauthorized, "Google Drive is not signed in.");
            }

            var response = await PostAsync(
                new Dictionary<string, string>
                {
                    ["grant_type"] = "refresh_token",
                    ["refresh_token"] = refresh,
                    ["client_id"] = _client.ClientId,
                    ["client_secret"] = _client.ClientSecret,
                },
                cancellationToken).ConfigureAwait(false);
            var access = Remember(response);

            // Google may hand out a new refresh token with a refresh, and the old one can stop working.
            if (response.RefreshToken is { Length: > 0 } rotated && rotated != refresh)
                await StoreRotatedAsync(rotated, cancellationToken).ConfigureAwait(false);
            return access;
        }
        finally
        {
            _gate.Release();
        }
    }

    /// <summary>Keeps a rotated refresh token. One the store cannot take yet is held here and stored with the next refresh.</summary>
    private async Task StoreRotatedAsync(string refresh, CancellationToken cancellationToken)
    {
        try
        {
            await _secrets.SetAsync(GoogleSecretKeys.RefreshToken, refresh, cancellationToken).ConfigureAwait(false);
            _unsaved = null;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or System.Security.Cryptography.CryptographicException)
        {
            _unsaved = refresh;
        }
    }

    /// <summary>Drops the cached access token, so a signed-out session stops at once.</summary>
    public void Forget()
    {
        _gate.Wait();
        try
        {
            _token = null;
            _unsaved = null;
        }
        finally
        {
            _gate.Release();
        }
    }

    /// <summary>Stores what a sign-in or a refresh returned and returns the access token.</summary>
    internal string Remember(GoogleTokenResponse response)
    {
        _token = response.AccessToken ?? throw new SyncTransportException(SyncTransportFailure.Unauthorized, "Google returned no access token.");
        _expires = _time.GetUtcNow().AddSeconds(response.ExpiresIn);
        return _token;
    }

    internal async Task<GoogleTokenResponse> PostAsync(Dictionary<string, string> form, CancellationToken cancellationToken)
    {
        HttpResponseMessage reply;
        using (var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken))
        {
            limit.CancelAfter(RequestTimeout);
            try
            {
                reply = await _http.PostAsync(_client.TokenUri, new FormUrlEncodedContent(form), limit.Token).ConfigureAwait(false);
            }
            catch (HttpRequestException ex)
            {
                throw new SyncTransportException(SyncTransportFailure.Transient, "Google sign-in could not be reached.", inner: ex);
            }
            catch (OperationCanceledException ex) when (!cancellationToken.IsCancellationRequested)
            {
                throw new SyncTransportException(SyncTransportFailure.Transient, "Google sign-in did not answer in time.", inner: ex);
            }
        }

        using (reply)
        {
            var status = (int)reply.StatusCode;
            if (status >= 500)
                throw new SyncTransportException(SyncTransportFailure.Transient, $"Google sign-in failed with {status}.");
            if (status == 429)
                throw new SyncTransportException(SyncTransportFailure.RateLimited, "Google sign-in asked to slow down.");
            if (!reply.IsSuccessStatusCode)
            {
                // A refused or revoked grant needs a new sign-in. Other client errors are a setup problem.
                var error = await ReadErrorAsync(reply, cancellationToken).ConfigureAwait(false);
                if (error is "invalid_grant" or "invalid_client" or "unauthorized_client" or null)
                    throw new SyncTransportException(SyncTransportFailure.Unauthorized, "Google refused the sign-in.");
                var rejected = new SyncTransportException(SyncTransportFailure.Transient, $"Google sign-in was rejected ({error}).");
                rejected.Data[DriveApi.SignInRejectedKey] = true;
                throw rejected;
            }

            try
            {
                return await reply.Content.ReadFromJsonAsync<GoogleTokenResponse>(cancellationToken).ConfigureAwait(false)
                    ?? throw new SyncTransportException(SyncTransportFailure.Transient, "Google returned an empty answer.");
            }
            catch (JsonException ex)
            {
                throw new SyncTransportException(SyncTransportFailure.Transient, "Google returned an answer that is not JSON.", inner: ex);
            }
        }
    }

    private static async Task<string?> ReadErrorAsync(HttpResponseMessage reply, CancellationToken cancellationToken)
    {
        try
        {
            using var document = await JsonDocument.ParseAsync(await reply.Content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false), cancellationToken: cancellationToken).ConfigureAwait(false);
            return document.RootElement.TryGetProperty("error", out var error) && error.ValueKind == JsonValueKind.String ? error.GetString() : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }
}
