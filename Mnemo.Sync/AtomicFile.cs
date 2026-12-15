namespace Mnemo.Sync;

/// <summary>
/// Replaces a whole file through a temporary one. A crash or power cut leaves either the old content or the new.
/// </summary>
internal static class AtomicFile
{
    /// <summary>Creates the folder when it is missing.</summary>
    public static void Write(string path, byte[] content)
    {
        using var file = new Replacement(path);
        file.Stream.Write(content);
        file.Commit();
    }

    /// <inheritdoc cref="Write"/>
    public static async Task WriteAsync(string path, byte[] content, CancellationToken cancellationToken)
    {
        using var file = new Replacement(path);
        await file.Stream.WriteAsync(content, cancellationToken).ConfigureAwait(false);
        file.Commit();
    }

    private sealed class Replacement : IDisposable
    {
        private readonly string _path;
        private readonly string _temp;

        public Replacement(string path)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            _path = path;
            _temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            Stream = new FileStream(_temp, FileMode.CreateNew, FileAccess.Write, FileShare.None, 4096, useAsync: true);
        }

        public FileStream Stream { get; }

        public void Commit()
        {
            // Written to disk before the rename. Otherwise a crash could leave the new name on an empty file.
            Stream.Flush(flushToDisk: true);
            Stream.Dispose();
            File.Move(_temp, _path, overwrite: true);
        }

        public void Dispose()
        {
            Stream.Dispose();
            if (File.Exists(_temp))
                File.Delete(_temp);
        }
    }
}
