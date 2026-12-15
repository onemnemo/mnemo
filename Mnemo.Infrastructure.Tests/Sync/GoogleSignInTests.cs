using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Web;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Secrets;
using Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class GoogleSignInTests
{
    private sealed class MemorySecretStore : ISecretStore
    {
        public Dictionary<string, string> Values { get; } = new();

        public Task<string?> GetAsync(string key, CancellationToken cancellationToken) =>
            Task.FromResult(Values.TryGetValue(key, out var value) ? value : null);

        public Task SetAsync(string key, string value, CancellationToken cancellationToken)
        {
            Values[key] = value;
            return Task.CompletedTask;
        }

        public Task DeleteAsync(string key, CancellationToken cancellationToken)
        {
            Values.Remove(key);
            return Task.CompletedTask;
        }
    }

    private sealed class BrokenSecretStore : ISecretStore
    {
        public Task<string?> GetAsync(string key, CancellationToken cancellationToken) => throw new IOException("The file is locked.");

        public Task SetAsync(string key, string value, CancellationToken cancellationToken) => throw new IOException("The file is locked.");

        public Task DeleteAsync(string key, CancellationToken cancellationToken) => Task.CompletedTask;
    }

    private sealed class TokenEndpoint : HttpMessageHandler
    {
        public List<Dictionary<string, string>> Forms { get; } = new();

        public HttpStatusCode Status { get; set; } = HttpStatusCode.OK;

        public string RefreshToken { get; set; } = "refresh-1";

        public string? Error { get; set; }

        /// <summary>A refresh hands out this new refresh token, as Google may.</summary>
        public string? RotateTo { get; set; }

        public string? Scope { get; set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var text = await request.Content!.ReadAsStringAsync(cancellationToken);
            var form = HttpUtility.ParseQueryString(text).AllKeys.ToDictionary(k => k!, k => HttpUtility.ParseQueryString(text)[k]!);
            Forms.Add(form);
            if (Error is not null)
                return new HttpResponseMessage(Status) { Content = new StringContent(JsonSerializer.Serialize(new { error = Error }), Encoding.UTF8, "application/json") };
            var json = JsonSerializer.Serialize(new { access_token = "access-" + Forms.Count, expires_in = 3600, refresh_token = form["grant_type"] == "authorization_code" ? RefreshToken : RotateTo, scope = Scope });
            return new HttpResponseMessage(Status) { Content = new StringContent(json, Encoding.UTF8, "application/json") };
        }
    }

    private static readonly GoogleOAuthClient Client = new("test-client", "test-secret", "https://accounts.example/auth", "https://tokens.example/token");

    private static (GoogleTokenSource Tokens, GoogleDesktopSignIn SignIn, TokenEndpoint Endpoint, MemorySecretStore Secrets, ManualTimeProvider Time) Build()
    {
        var endpoint = new TokenEndpoint();
        var secrets = new MemorySecretStore();
        var time = new ManualTimeProvider();
        var tokens = new GoogleTokenSource(new HttpClient(endpoint), Client, secrets, time);
        return (tokens, new GoogleDesktopSignIn(tokens, Client, secrets), endpoint, secrets, time);
    }

    private static async Task Answer(Uri sign, string? overrideState = null, string? error = null)
    {
        var query = HttpUtility.ParseQueryString(sign.Query);
        var redirect = query["redirect_uri"]!;
        var state = overrideState ?? query["state"]!;
        var tail = error is null ? $"code=abc&state={state}" : $"error={error}&state={state}";
        using var browser = new HttpClient();
        await browser.GetAsync($"{redirect}/?{tail}");
    }

    [Fact]
    public async Task Sign_in_asks_for_the_app_data_scope_only_and_proves_the_code_with_pkce()
    {
        var (_, signIn, endpoint, secrets, _) = Build();
        Uri? asked = null;

        await signIn.SignInAsync(
            uri =>
            {
                asked = uri;
                return Answer(uri);
            },
            default);

        var query = HttpUtility.ParseQueryString(asked!.Query);
        Assert.Equal("https://www.googleapis.com/auth/drive.appdata", query["scope"]);
        Assert.Equal("S256", query["code_challenge_method"]);
        Assert.StartsWith("http://127.0.0.1:", query["redirect_uri"], StringComparison.Ordinal);
        var exchange = endpoint.Forms.Single();
        var challenge = Convert.ToBase64String(SHA256.HashData(Encoding.ASCII.GetBytes(exchange["code_verifier"]))).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        Assert.Equal(query["code_challenge"], challenge);
        Assert.Equal("abc", exchange["code"]);
        Assert.Equal("refresh-1", secrets.Values[GoogleSecretKeys.RefreshToken]);
    }

    [Fact]
    public async Task A_forged_answer_with_the_wrong_state_is_ignored_and_the_real_one_still_works()
    {
        var (_, signIn, endpoint, secrets, _) = Build();

        await signIn.SignInAsync(
            async uri =>
            {
                await Answer(uri, overrideState: "forged");
                Assert.Empty(endpoint.Forms);
                await Answer(uri);
            },
            default);

        Assert.Equal("refresh-1", secrets.Values[GoogleSecretKeys.RefreshToken]);
    }

    [Fact]
    public async Task A_connection_that_says_nothing_does_not_hold_up_the_real_answer()
    {
        var (_, signIn, _, secrets, _) = Build();
        System.Net.Sockets.TcpClient? silent = null;

        await signIn.SignInAsync(
            async uri =>
            {
                var port = int.Parse(HttpUtility.ParseQueryString(uri.Query)["redirect_uri"]!.Split(':')[2]);
                silent = new System.Net.Sockets.TcpClient();
                await silent.ConnectAsync(System.Net.IPAddress.Loopback, port);
                await Answer(uri);
            },
            default,
            connectionTimeout: TimeSpan.FromMilliseconds(300));
        silent?.Dispose();

        Assert.True(secrets.Values.ContainsKey(GoogleSecretKeys.RefreshToken));
    }

    [Fact]
    public async Task A_declined_sign_in_is_reported()
    {
        var (_, signIn, _, secrets, _) = Build();

        await Assert.ThrowsAsync<SyncTransportException>(() =>
            signIn.SignInAsync(uri => Answer(uri, error: "access_denied"), default));

        Assert.Empty(secrets.Values);
    }

    [Fact]
    public async Task A_sign_in_nobody_finishes_times_out()
    {
        var (_, signIn, _, _, _) = Build();

        var ex = await Assert.ThrowsAsync<SyncTransportException>(() =>
            signIn.SignInAsync(_ => Task.CompletedTask, default, TimeSpan.FromMilliseconds(200)));

        Assert.Equal(SyncTransportFailure.Unauthorized, ex.Failure);
    }

    [Fact]
    public async Task The_access_token_is_reused_until_it_nears_its_end_then_refreshed()
    {
        var (tokens, _, endpoint, secrets, time) = Build();
        secrets.Values[GoogleSecretKeys.RefreshToken] = "refresh-1";

        var first = await tokens.GetAccessTokenAsync(false, default);
        var again = await tokens.GetAccessTokenAsync(false, default);
        time.Advance(TimeSpan.FromMinutes(59.5));
        var later = await tokens.GetAccessTokenAsync(false, default);

        Assert.Equal(first, again);
        Assert.NotEqual(first, later);
        Assert.All(endpoint.Forms, f => Assert.Equal("refresh_token", f["grant_type"]));
        Assert.Equal(2, endpoint.Forms.Count);
    }

    [Fact]
    public async Task Without_a_stored_token_the_device_counts_as_signed_out()
    {
        var (tokens, _, _, _, _) = Build();

        var ex = await Assert.ThrowsAsync<SyncTransportException>(() => tokens.GetAccessTokenAsync(false, default));

        Assert.Equal(SyncTransportFailure.Unauthorized, ex.Failure);
    }

    [Fact]
    public async Task A_refused_refresh_is_unauthorized_and_a_server_error_is_transient()
    {
        var (tokens, _, endpoint, secrets, _) = Build();
        secrets.Values[GoogleSecretKeys.RefreshToken] = "refresh-1";

        endpoint.Status = HttpStatusCode.BadRequest;
        Assert.Equal(SyncTransportFailure.Unauthorized, (await Assert.ThrowsAsync<SyncTransportException>(() => tokens.GetAccessTokenAsync(true, default))).Failure);
        endpoint.Status = HttpStatusCode.BadGateway;
        Assert.Equal(SyncTransportFailure.Transient, (await Assert.ThrowsAsync<SyncTransportException>(() => tokens.GetAccessTokenAsync(true, default))).Failure);
    }

    [Fact]
    public async Task Sign_out_removes_the_stored_token_and_the_cached_access_token()
    {
        var (tokens, signIn, _, secrets, _) = Build();
        secrets.Values[GoogleSecretKeys.RefreshToken] = "refresh-1";
        await tokens.GetAccessTokenAsync(false, default);

        await signIn.SignOutAsync(default);

        Assert.Empty(secrets.Values);
        var ex = await Assert.ThrowsAsync<SyncTransportException>(() => tokens.GetAccessTokenAsync(false, default));
        Assert.Equal(SyncTransportFailure.Unauthorized, ex.Failure);
    }

    [Fact]
    public async Task A_revoked_grant_needs_a_new_sign_in_and_a_busy_endpoint_is_a_rate_limit()
    {
        var (tokens, _, endpoint, secrets, _) = Build();
        secrets.Values[GoogleSecretKeys.RefreshToken] = "refresh-1";

        endpoint.Status = HttpStatusCode.BadRequest;
        endpoint.Error = "invalid_grant";
        Assert.Equal(SyncTransportFailure.Unauthorized, (await Assert.ThrowsAsync<SyncTransportException>(() => tokens.GetAccessTokenAsync(true, default))).Failure);
        endpoint.Error = "invalid_request";
        Assert.Equal(SyncTransportFailure.Transient, (await Assert.ThrowsAsync<SyncTransportException>(() => tokens.GetAccessTokenAsync(true, default))).Failure);
        endpoint.Status = HttpStatusCode.TooManyRequests;
        Assert.Equal(SyncTransportFailure.RateLimited, (await Assert.ThrowsAsync<SyncTransportException>(() => tokens.GetAccessTokenAsync(true, default))).Failure);
    }

    [Fact]
    public async Task A_secret_store_that_cannot_read_its_file_is_a_transient_failure()
    {
        var endpoint = new TokenEndpoint();
        var tokens = new GoogleTokenSource(new HttpClient(endpoint), Client, new BrokenSecretStore(), new ManualTimeProvider());

        var ex = await Assert.ThrowsAsync<SyncTransportException>(() => tokens.GetAccessTokenAsync(false, default));

        Assert.Equal(SyncTransportFailure.Transient, ex.Failure);
    }

    [Fact]
    public async Task A_refresh_token_Google_rotates_is_stored_and_used_next()
    {
        var (tokens, _, endpoint, secrets, _) = Build();
        secrets.Values[GoogleSecretKeys.RefreshToken] = "refresh-1";
        endpoint.RotateTo = "refresh-2";

        await tokens.GetAccessTokenAsync(false, default);
        endpoint.RotateTo = null;
        await tokens.GetAccessTokenAsync(true, default);

        Assert.Equal("refresh-2", secrets.Values[GoogleSecretKeys.RefreshToken]);
        Assert.Equal("refresh-2", endpoint.Forms[1]["refresh_token"]);
    }

    [Fact]
    public async Task A_sign_in_that_did_not_grant_the_drive_folder_is_refused_and_stores_nothing()
    {
        var (_, signIn, endpoint, secrets, _) = Build();
        endpoint.Scope = "openid email";

        var ex = await Assert.ThrowsAsync<SyncTransportException>(() => signIn.SignInAsync(uri => Answer(uri), default));

        Assert.Equal(SyncTransportFailure.Unauthorized, ex.Failure);
        Assert.Empty(secrets.Values);
    }

    [Fact]
    public async Task A_sign_in_that_granted_the_drive_folder_among_others_is_kept()
    {
        var (_, signIn, endpoint, secrets, _) = Build();
        endpoint.Scope = "openid " + GoogleDesktopSignIn.DriveAppDataScope;

        await signIn.SignInAsync(uri => Answer(uri), default);

        Assert.Equal("refresh-1", secrets.Values[GoogleSecretKeys.RefreshToken]);
    }

    [Fact]
    public async Task A_browser_that_drops_the_connection_after_sending_the_code_still_signs_in()
    {
        var (_, signIn, _, secrets, _) = Build();

        await signIn.SignInAsync(
            async uri =>
            {
                var query = HttpUtility.ParseQueryString(uri.Query);
                var port = new Uri(query["redirect_uri"]!).Port;
                using var browser = new System.Net.Sockets.TcpClient();
                await browser.ConnectAsync(IPAddress.Loopback, port);
                browser.LingerState = new System.Net.Sockets.LingerOption(true, 0);
                await browser.GetStream().WriteAsync(Encoding.ASCII.GetBytes($"GET /?code=abc&state={query["state"]} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"));
                browser.Close();
            },
            default);

        Assert.Equal("refresh-1", secrets.Values[GoogleSecretKeys.RefreshToken]);
    }

    private sealed class DroppedStream : MemoryStream
    {
        public override ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken cancellationToken = default) =>
            ValueTask.FromException(new IOException("The browser went away."));
    }

    [Fact]
    public async Task A_reply_to_a_browser_that_went_away_reports_it_instead_of_throwing()
    {
        Assert.False(await GoogleDesktopSignIn.TryReplyAsync(new DroppedStream(), "done", default));
        Assert.True(await GoogleDesktopSignIn.TryReplyAsync(new MemoryStream(), "done", default));
    }

    [Fact]
    public void Printing_a_token_response_shows_neither_token()
    {
        var response = new GoogleTokenResponse("access-secret", 3600, "refresh-secret");

        Assert.DoesNotContain("secret", response.ToString(), StringComparison.Ordinal);
    }

    [Fact]
    public void The_client_file_is_read_and_its_values_never_appear_in_text()
    {
        var path = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N") + ".json");
        try
        {
            File.WriteAllText(path, """{"installed":{"client_id":"id-value","client_secret":"secret-value","auth_uri":"https://a.example/auth","token_uri":"https://t.example/token"}}""");

            var client = GoogleOAuthClient.FromFile(path);

            Assert.Equal("id-value", client.ClientId);
            Assert.Equal("secret-value", client.ClientSecret);
            Assert.DoesNotContain("secret-value", client.ToString(), StringComparison.Ordinal);
            Assert.DoesNotContain("id-value", client.ToString(), StringComparison.Ordinal);
        }
        finally
        {
            File.Delete(path);
        }
    }

    [Fact]
    public void A_client_file_without_the_installed_block_is_refused()
    {
        var path = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N") + ".json");
        try
        {
            File.WriteAllText(path, """{"web":{}}""");
            Assert.Throws<InvalidDataException>(() => GoogleOAuthClient.FromFile(path));
        }
        finally
        {
            File.Delete(path);
        }
    }

    [Fact]
    public async Task The_windows_store_round_trips_a_value_and_keeps_it_unreadable_on_disk()
    {
        if (!OperatingSystem.IsWindows())
            return;
        var directory = Path.Combine(Path.GetTempPath(), "mnemo-secrets-" + Guid.NewGuid().ToString("N"));
        try
        {
            var store = new DpapiSecretStore(directory);
            Assert.Null(await store.GetAsync("k", default));

            await store.SetAsync("k", "refresh-token-value", default);

            Assert.Equal("refresh-token-value", await store.GetAsync("k", default));
            var onDisk = File.ReadAllBytes(Directory.GetFiles(directory).Single());
            Assert.DoesNotContain("refresh-token-value", Encoding.UTF8.GetString(onDisk), StringComparison.Ordinal);

            await store.DeleteAsync("k", default);
            Assert.Null(await store.GetAsync("k", default));
        }
        finally
        {
            if (Directory.Exists(directory))
                Directory.Delete(directory, true);
        }
    }
}
