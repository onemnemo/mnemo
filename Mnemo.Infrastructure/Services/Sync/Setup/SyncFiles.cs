using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Secrets;

namespace Mnemo.Infrastructure.Services.Sync.Setup;

/// <summary>
/// What sync keeps under its own folder of the profile. The folder is not part of a profile backup,
/// so a backup never carries another device's sync bookkeeping or secrets.
/// </summary>
public static class SyncFiles
{
    public const string StateFileName = "state.db";
    public const string ConfigFileName = "config.json";
    public const string LockFileName = "sync.lock";
    public const string SecretsDirectoryName = "secrets";
    public const string CacheDirectoryName = "cache";

    /// <summary>The secret that holds the unlocked library key ring. The passphrase itself is never kept.</summary>
    public const string RingSecretKey = "sync.library.ring";

    public static string StatePath(string syncDirectory) => Path.Combine(syncDirectory, StateFileName);

    /// <summary>The state file and the journal files SQLite can leave beside it.</summary>
    public static IEnumerable<string> StateFiles(string syncDirectory)
    {
        var state = StatePath(syncDirectory);
        yield return state;
        yield return state + "-wal";
        yield return state + "-shm";
        yield return state + "-journal";
    }

    /// <summary>Deletes the state, so the next run links as a new device. Missing files are fine.</summary>
    public static void DeleteState(string syncDirectory)
    {
        foreach (var path in StateFiles(syncDirectory))
        {
            if (File.Exists(path))
                File.Delete(path);
        }
    }

    /// <summary>The secret store for this platform, or null where none exists yet. There is no plaintext fallback.</summary>
    public static ISecretStore? CreateSecretStore(string syncDirectory) =>
        OperatingSystem.IsWindows()
            ? new DpapiSecretStore(Path.Combine(syncDirectory, SecretsDirectoryName))
            : null;
}
