namespace Mnemo.Core.Services.Sync;

/// <summary>
/// Keeps small secrets such as sign-in tokens where only this user and this device can read them.
/// Each platform host supplies its own: DPAPI on Windows, the Keystore on Android. A host with none
/// cannot keep a sign-in between runs.
/// </summary>
public interface ISecretStore
{
    /// <summary>The stored value, or null when there is none or it cannot be read on this device.</summary>
    Task<string?> GetAsync(string key, CancellationToken cancellationToken);

    Task SetAsync(string key, string value, CancellationToken cancellationToken);

    Task DeleteAsync(string key, CancellationToken cancellationToken);
}
