using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;

namespace Mnemo.Host.Sync;

/// <summary>The cloud account sync runs against, with one transport for the process and its sign-in.</summary>
public interface ISyncCloudAccount
{
    ISyncTransport Transport { get; }

    /// <summary>True when a sign-in is kept on this device. Says nothing about whether the cloud still accepts it.</summary>
    Task<bool> IsSignedInAsync(CancellationToken cancellationToken);

    /// <summary>Signs in through the browser and keeps the sign-in. Throws when it does not finish.</summary>
    Task SignInAsync(Func<Uri, Task> openBrowser, GoogleSignInPages pages, CancellationToken cancellationToken);

    Task SignOutAsync(CancellationToken cancellationToken);

    /// <summary>
    /// Forgets what the transport knows about the cloud. Needed when the signed-in account may have changed.
    /// </summary>
    Task ResetAsync();
}

/// <summary>The app folder in Google Drive, signed in through the system browser.</summary>
public sealed class GoogleSyncAccount : ISyncCloudAccount
{
    private readonly ISecretStore _secrets;
    private readonly GoogleDesktopSignIn _signIn;
    private readonly GoogleDriveTransport _transport;

    public GoogleSyncAccount(ISecretStore secrets, GoogleDesktopSignIn signIn, GoogleDriveTransport transport)
    {
        _secrets = secrets;
        _signIn = signIn;
        _transport = transport;
    }

    public ISyncTransport Transport => _transport;

    public async Task<bool> IsSignedInAsync(CancellationToken cancellationToken) =>
        await _secrets.GetAsync(GoogleSecretKeys.RefreshToken, cancellationToken).ConfigureAwait(false) is not null;

    public Task SignInAsync(Func<Uri, Task> openBrowser, GoogleSignInPages pages, CancellationToken cancellationToken) =>
        _signIn.SignInAsync(openBrowser, cancellationToken, pages: pages);

    public Task SignOutAsync(CancellationToken cancellationToken) => _signIn.SignOutAsync(cancellationToken);

    public Task ResetAsync() => _transport.ResetAsync();
}
