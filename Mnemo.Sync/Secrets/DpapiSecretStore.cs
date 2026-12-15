using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Text;
using Mnemo.Sync;

namespace Mnemo.Sync.Secrets;

/// <summary>
/// The secret store on Windows. Each value is encrypted with DPAPI for the current user and written to its own file.
/// A copied profile folder cannot be read on another account or machine.
/// </summary>
[SupportedOSPlatform("windows")]
public sealed class DpapiSecretStore : ISecretStore
{
    private static readonly byte[] Entropy = "mnemo/secret/v1"u8.ToArray();

    private readonly string _directory;

    public DpapiSecretStore(string directory)
    {
        _directory = directory;
    }

    public async Task<string?> GetAsync(string key, CancellationToken cancellationToken)
    {
        var path = PathFor(key);
        if (!File.Exists(path))
            return null;
        try
        {
            var sealedBytes = await File.ReadAllBytesAsync(path, cancellationToken).ConfigureAwait(false);
            return Encoding.UTF8.GetString(ProtectedData.Unprotect(sealedBytes, Entropy, DataProtectionScope.CurrentUser));
        }
        catch (CryptographicException)
        {
            // Written by another user or machine. The caller treats it as signed out.
            return null;
        }
    }

    public Task SetAsync(string key, string value, CancellationToken cancellationToken) =>
        AtomicFile.WriteAsync(
            PathFor(key),
            ProtectedData.Protect(Encoding.UTF8.GetBytes(value), Entropy, DataProtectionScope.CurrentUser),
            cancellationToken);

    public Task DeleteAsync(string key, CancellationToken cancellationToken)
    {
        var path = PathFor(key);
        if (File.Exists(path))
            File.Delete(path);
        return Task.CompletedTask;
    }

    // The key is hashed so it never has to be a legal file name.
    private string PathFor(string key) =>
        Path.Combine(_directory, Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(key)))[..32].ToLowerInvariant() + ".secret");
}
