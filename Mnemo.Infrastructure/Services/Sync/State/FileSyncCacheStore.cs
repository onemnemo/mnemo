using System.Security.Cryptography;
using System.Text;
using Mnemo.Core.Services.Sync;

namespace Mnemo.Infrastructure.Services.Sync.State;

/// <summary>
/// Keeps each cache entry in its own file in one folder. A write goes to a temporary file that
/// then replaces the old one, so a crash leaves either the old entry or the new one.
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

    public async Task SetAsync(string key, string value, CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(_directory);
        var path = PathFor(key);
        var temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            await using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None, 4096, useAsync: true))
            {
                await stream.WriteAsync(Encoding.UTF8.GetBytes(value), cancellationToken).ConfigureAwait(false);
                // On disk before the rename, so a crash cannot leave the new name pointing at an empty file.
                stream.Flush(flushToDisk: true);
            }
            File.Move(temp, path, overwrite: true);
        }
        finally
        {
            if (File.Exists(temp))
                File.Delete(temp);
        }
    }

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
