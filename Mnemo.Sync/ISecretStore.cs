namespace Mnemo.Sync;

/// <summary>
/// Keeps small secrets such as sign-in tokens where only this user on this device can read them. Each platform has
/// its own, such as DPAPI on Windows and the Keystore on Android. Without one a sign-in is not kept between runs.
/// </summary>
public interface ISecretStore
{
    /// <summary>Returns null when there is no value or it cannot be read on this device.</summary>
    Task<string?> GetAsync(string key, CancellationToken cancellationToken);

    Task SetAsync(string key, string value, CancellationToken cancellationToken);

    Task DeleteAsync(string key, CancellationToken cancellationToken);
}
