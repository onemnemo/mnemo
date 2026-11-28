using System.Security.Cryptography;
using System.Text;
using Mnemo.Sync;

namespace Mnemo.Sync.State;

/// <summary>
/// Keeps each cache entry in its own file in one folder. A crash during a write leaves either the old
/// entry or the new one.
/// </summary>
public sealed class FileSyncCacheStore : ISyncCacheStore
{
    private readonly string _directory;

    public FileSyncCacheStore(string directory)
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
            return await File.ReadAllTextAsync(path, Encoding.UTF8, cancellationToken).ConfigureAwait(false);
        }
        catch (FileNotFoundException)
        {
            return null;
        }
    }

    public Task SetAsync(string key, string value, CancellationToken cancellationToken) =>
        AtomicFile.WriteAsync(PathFor(key), Encoding.UTF8.GetBytes(value), cancellationToken);

    public Task DeleteAsync(string key, CancellationToken cancellationToken)
    {
        var path = PathFor(key);
        if (File.Exists(path))
            File.Delete(path);
        return Task.CompletedTask;
    }

    // The key is hashed so it never has to be a legal file name.
    internal string PathFor(string key) =>
        Path.Combine(_directory, Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(key)))[..32].ToLowerInvariant() + ".json");
}
