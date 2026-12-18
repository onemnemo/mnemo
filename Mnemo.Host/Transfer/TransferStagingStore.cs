using Mnemo.Infrastructure.Common;

namespace Mnemo.Host.Transfer;

// Deleting the whole tree while the app is closed loses nothing.
public static class TransferStagingStore
{
    public const string ProfileBackupImportCode = "profile_backup_requires_restore";
    public const string ProfileBackupImportMessage =
        "This is a full backup. Restore it from Settings, under Storage and data.";

    // Long enough to outlast an import dialog left open.
    private static readonly TimeSpan StaleAfter = TimeSpan.FromHours(6);

    // A package staged once is read by several modules. Each module that described it holds a claim,
    // and the upload is deleted when the last claim goes.
    private static readonly Dictionary<string, HashSet<string>> Claims = new(StringComparer.Ordinal);
    private static readonly Lock ClaimsLock = new();

    public static string Directory => Path.Combine(MnemoAppPaths.GetLocalUserDataRoot(), "transfer-staging");

    // Validating the shape keeps a request from naming a path outside the staging directory.
    public static bool IsValidStagingId(string? stagingId) =>
        stagingId is { Length: 32 } && stagingId.All(Uri.IsHexDigit);

    public static bool IsProfileBackup(string? fileName) =>
        string.Equals(Path.GetExtension(fileName), ".mnemo-backup", StringComparison.OrdinalIgnoreCase);

    // The CSV adapter names the deck after the file so the name must survive staging.
    public static (string StagingId, string Path) CreateUpload(string? originalFileName)
    {
        var stagingId = Guid.NewGuid().ToString("N");
        var directory = Path.Combine(Directory, stagingId);
        System.IO.Directory.CreateDirectory(directory);
        return (stagingId, Path.Combine(directory, SafeFileName(originalFileName)));
    }

    public static string? ResolveUpload(string? stagingId)
    {
        if (!IsValidStagingId(stagingId))
            return null;

        var directory = Path.Combine(Directory, stagingId!);
        if (!System.IO.Directory.Exists(directory))
            return null;

        return System.IO.Directory.EnumerateFiles(directory).FirstOrDefault();
    }

    /// <summary>Discards a staged upload. Safe to call for an id that is already gone.</summary>
    public static void DeleteUpload(string? stagingId)
    {
        if (!IsValidStagingId(stagingId))
            return;

        lock (ClaimsLock)
        {
            Claims.Remove(stagingId!);
            TryDelete(() => System.IO.Directory.Delete(Path.Combine(Directory, stagingId!), recursive: true));
        }
    }

    /// <summary>Records that a module will read a shared upload. False when the upload is gone.</summary>
    public static bool Claim(string? stagingId, string part)
    {
        if (!IsValidStagingId(stagingId))
            return false;

        lock (ClaimsLock)
        {
            if (!System.IO.Directory.Exists(Path.Combine(Directory, stagingId!)))
                return false;
            if (!Claims.TryGetValue(stagingId!, out var parts))
                Claims[stagingId!] = parts = new HashSet<string>(StringComparer.Ordinal);
            parts.Add(part);
            return true;
        }
    }

    /// <summary>
    /// Called where a module is done with an upload. A shared upload loses this module's claim and is deleted
    /// once no module holds one. Any other upload is deleted.
    /// </summary>
    public static void Consume(string? stagingId, string part)
    {
        if (!IsValidStagingId(stagingId))
            return;

        lock (ClaimsLock)
        {
            if (Claims.TryGetValue(stagingId!, out var parts))
            {
                parts.Remove(part);
                if (parts.Count > 0)
                    return;
            }
            DeleteUpload(stagingId);
        }
    }

    /// <summary>
    /// Drops one module's claim without deleting the upload, for a module that failed to read it. Another module
    /// may not have described the package yet, so an upload left with no claim waits for the stale sweep.
    /// </summary>
    public static void Unclaim(string? stagingId, string part)
    {
        if (!IsValidStagingId(stagingId))
            return;

        lock (ClaimsLock)
        {
            if (Claims.TryGetValue(stagingId!, out var parts))
                parts.Remove(part);
        }
    }

    // DeleteOnClose only covers a stream that was opened so this covers the rest.
    public static void TryDeleteFile(string path) => TryDelete(() =>
    {
        if (File.Exists(path))
            File.Delete(path);
    });

    // The name on disk is internal since the download name travels in the header.
    public static string CreateExportPath(string extension)
    {
        System.IO.Directory.CreateDirectory(Directory);
        return Path.Combine(Directory, $"export-{Guid.NewGuid():N}{extension}");
    }

    // Runs on upload rather than on a timer.
    public static void SweepStale()
    {
        if (!System.IO.Directory.Exists(Directory))
            return;

        var cutoff = DateTime.UtcNow - StaleAfter;
        foreach (var entry in System.IO.Directory.EnumerateFileSystemEntries(Directory))
        {
            // Last write time is used since some Linux filesystems report no creation time.
            TryDelete(() =>
            {
                if (System.IO.Directory.Exists(entry))
                {
                    if (System.IO.Directory.GetLastWriteTimeUtc(entry) < cutoff)
                    {
                        lock (ClaimsLock)
                            Claims.Remove(Path.GetFileName(entry));
                        System.IO.Directory.Delete(entry, recursive: true);
                    }
                }
                else if (File.GetLastWriteTimeUtc(entry) < cutoff)
                {
                    File.Delete(entry);
                }
            });
        }
    }

    private static void TryDelete(Action delete)
    {
        try
        {
            delete();
        }
        catch (IOException)
        {
        }
        catch (UnauthorizedAccessException)
        {
        }
    }

    // Adapter resolution keys off the extension so it must be kept.
    private static string SafeFileName(string? originalFileName)
    {
        var name = Path.GetFileName(originalFileName ?? string.Empty);
        foreach (var invalid in Path.GetInvalidFileNameChars())
            name = name.Replace(invalid, '_');

        // The extension is split off first since trimming would turn .csv into csv and break import.
        var extension = Path.GetExtension(name);
        var stem = extension.Length > 0 ? name[..^extension.Length] : name;
        stem = stem.Trim().Trim('.');
        return (string.IsNullOrWhiteSpace(stem) ? "import" : stem) + extension;
    }
}
