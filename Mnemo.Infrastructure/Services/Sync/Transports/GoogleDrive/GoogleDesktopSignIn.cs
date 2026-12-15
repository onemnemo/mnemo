using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Web;
using Mnemo.Core.Services.Sync;

namespace Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;

/// <summary>Why a sign-in did not finish, as the settings page words it.</summary>
public enum GoogleSignInFailure
{
    Declined,
    TimedOut,
    ScopeMissing,
    Failed,
}

/// <summary>The sentences the browser tab shows when the sign-in comes back, in the app language.</summary>
public sealed record GoogleSignInPages(string SignedIn, string Failed)
{
    public static readonly GoogleSignInPages English = new(
        "Mnemo is connected. You can close this tab.",
        "Mnemo could not connect. Go back to Mnemo to try again.");
}

/// <summary>
/// Signs in with the system browser. The authorization code comes back to a listener on
/// 127.0.0.1 and is traded for tokens with PKCE, so a code another program sees on the loopback is of no use to it.
/// </summary>
public sealed class GoogleDesktopSignIn
{
    public const string DriveAppDataScope = "https://www.googleapis.com/auth/drive.appdata";

    private static readonly TimeSpan DefaultTimeout = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan DefaultConnectionTimeout = TimeSpan.FromSeconds(10);

    private readonly GoogleTokenSource _tokens;
    private readonly GoogleOAuthClient _client;
    private readonly ISecretStore _secrets;

    public GoogleDesktopSignIn(GoogleTokenSource tokens, GoogleOAuthClient client, ISecretStore secrets)
    {
        _tokens = tokens;
        _client = client;
        _secrets = secrets;
    }

    /// <summary>Where a failed sign-in keeps its <see cref="GoogleSignInFailure"/> in the exception's data.</summary>
    public const string FailureKey = "signInFailure";

    /// <summary>Why <paramref name="error"/> ended a sign-in. Anything not marked by the sign-in itself is <see cref="GoogleSignInFailure.Failed"/>.</summary>
    public static GoogleSignInFailure FailureOf(Exception error) =>
        error.Data[FailureKey] is GoogleSignInFailure failure ? failure : GoogleSignInFailure.Failed;

    /// <param name="openBrowser">Opens the given address in the user's browser.</param>
    /// <param name="timeout">How long to wait for the user to finish in the browser.</param>
    /// <param name="connectionTimeout">How long a connection may stay silent before it is dropped.</param>
    /// <param name="pages">What the browser tab says at the end; English when null.</param>
    public async Task SignInAsync(
        Func<Uri, Task> openBrowser,
        CancellationToken cancellationToken,
        TimeSpan? timeout = null,
        TimeSpan? connectionTimeout = null,
        GoogleSignInPages? pages = null)
    {
        pages ??= GoogleSignInPages.English;
        var listener = new TcpListener(IPAddress.Loopback, 0) { ExclusiveAddressUse = true };
        listener.Start();
        try
        {
            var port = ((IPEndPoint)listener.LocalEndpoint).Port;
            var redirect = $"http://127.0.0.1:{port}";
            var verifier = Base64Url(RandomNumberGenerator.GetBytes(48));
            var challenge = Base64Url(SHA256.HashData(Encoding.ASCII.GetBytes(verifier)));
            var state = Base64Url(RandomNumberGenerator.GetBytes(24));

            var query = new Dictionary<string, string>
            {
                ["client_id"] = _client.ClientId,
                ["redirect_uri"] = redirect,
                ["response_type"] = "code",
                ["scope"] = DriveAppDataScope,
                ["code_challenge"] = challenge,
                ["code_challenge_method"] = "S256",
                ["state"] = state,
                ["access_type"] = "offline",
                ["prompt"] = "consent",
            };
            var address = new Uri(_client.AuthUri + "?" + string.Join('&', query.Select(p => $"{p.Key}={Uri.EscapeDataString(p.Value)}")));
            using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            limit.CancelAfter(timeout ?? DefaultTimeout);
            var waiting = WaitForCodeAsync(listener, state, connectionTimeout ?? DefaultConnectionTimeout, pages, limit.Token);
            try
            {
                await openBrowser(address).ConfigureAwait(false);
            }
            catch
            {
                limit.Cancel();
                await Task.WhenAny(waiting).ConfigureAwait(false);
                throw;
            }
            string code;
            try
            {
                code = await waiting.ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
            {
                throw Failure(GoogleSignInFailure.TimedOut, "The sign-in was not finished in time.");
            }

            var response = await _tokens.PostAsync(
                new Dictionary<string, string>
                {
                    ["grant_type"] = "authorization_code",
                    ["code"] = code,
                    ["client_id"] = _client.ClientId,
                    ["client_secret"] = _client.ClientSecret,
                    ["redirect_uri"] = redirect,
                    ["code_verifier"] = verifier,
                },
                cancellationToken).ConfigureAwait(false);
            if (string.IsNullOrEmpty(response.RefreshToken))
                throw Failure(GoogleSignInFailure.Failed, "Google returned no refresh token.");

            // The consent screen lets the user untick the Drive permission, and the sign-in still succeeds.
            if (response.Scope is { } granted && !granted.Split(' ', StringSplitOptions.RemoveEmptyEntries).Contains(DriveAppDataScope, StringComparer.Ordinal))
                throw Failure(GoogleSignInFailure.ScopeMissing, "The sign-in did not allow access to the app's Google Drive folder.");
            await _secrets.SetAsync(GoogleSecretKeys.RefreshToken, response.RefreshToken, cancellationToken).ConfigureAwait(false);
            _tokens.Forget();
            _tokens.Remember(response);
        }
        finally
        {
            listener.Stop();
        }
    }

    public async Task SignOutAsync(CancellationToken cancellationToken)
    {
        _tokens.Forget();
        await _secrets.DeleteAsync(GoogleSecretKeys.RefreshToken, cancellationToken).ConfigureAwait(false);
    }

    private static SyncTransportException Failure(GoogleSignInFailure failure, string message)
    {
        var error = new SyncTransportException(SyncTransportFailure.Unauthorized, message);
        error.Data[FailureKey] = failure;
        return error;
    }

    private static async Task<string> WaitForCodeAsync(TcpListener listener, string expectedState, TimeSpan connectionTimeout, GoogleSignInPages pages, CancellationToken cancellationToken)
    {
        while (true)
        {
            using var socket = await listener.AcceptTcpClientAsync(cancellationToken).ConfigureAwait(false);
            var stream = socket.GetStream();
            string head;
            try
            {
                using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                limit.CancelAfter(connectionTimeout);
                head = await ReadHeadAsync(stream, limit.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
            {
                // A connection that says nothing must not hold up the real answer.
                continue;
            }
            catch (IOException)
            {
                continue;
            }

            var parts = head.Split(' ');
            var target = parts.Length > 1 ? parts[1] : "/";
            var question = target.IndexOf('?', StringComparison.Ordinal);
            var values = HttpUtility.ParseQueryString(question < 0 ? "" : target[(question + 1)..]);

            // Browsers also ask for a favicon, and other programs on this machine can knock. Neither is an answer.
            if ((values["code"] is null && values["error"] is null) || values["state"] != expectedState)
            {
                await TryReplyAsync(stream, "Mnemo is waiting for the sign-in.", cancellationToken).ConfigureAwait(false);
                continue;
            }

            // The answer is in hand, so a browser that drops the connection before the page arrives changes nothing.
            var declined = values["error"] is not null;
            await TryReplyAsync(stream, declined ? pages.Failed : pages.SignedIn, cancellationToken).ConfigureAwait(false);
            if (declined)
                throw Failure(GoogleSignInFailure.Declined, "The sign-in was declined.");
            return values["code"]!;
        }
    }

    private static async Task<string> ReadHeadAsync(NetworkStream stream, CancellationToken cancellationToken)
    {
        var buffer = new byte[8192];
        var length = 0;
        while (length < buffer.Length)
        {
            var read = await stream.ReadAsync(buffer.AsMemory(length), cancellationToken).ConfigureAwait(false);
            if (read == 0)
                break;
            length += read;
            if (Encoding.ASCII.GetString(buffer, 0, length).Contains("\r\n\r\n", StringComparison.Ordinal))
                break;
        }
        var text = Encoding.ASCII.GetString(buffer, 0, length);
        var end = text.IndexOf("\r\n", StringComparison.Ordinal);
        return end < 0 ? text : text[..end];
    }

    /// <summary>Writes the page for the browser. Returns false when the browser has already gone.</summary>
    internal static async Task<bool> TryReplyAsync(Stream stream, string message, CancellationToken cancellationToken)
    {
        var body = Encoding.UTF8.GetBytes($"<!doctype html><meta charset=\"utf-8\"><title>Mnemo</title><p>{WebUtility.HtmlEncode(message)}</p>");
        var head = Encoding.ASCII.GetBytes($"HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {body.Length}\r\nConnection: close\r\n\r\n");
        try
        {
            await stream.WriteAsync(head, cancellationToken).ConfigureAwait(false);
            await stream.WriteAsync(body, cancellationToken).ConfigureAwait(false);
            await stream.FlushAsync(cancellationToken).ConfigureAwait(false);
            return true;
        }
        catch (IOException)
        {
            return false;
        }
    }

    internal static string Base64Url(byte[] bytes) =>
        Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
