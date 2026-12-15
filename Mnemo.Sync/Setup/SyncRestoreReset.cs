using Mnemo.Sync;

namespace Mnemo.Sync.Setup;

/// <summary>
/// Turns sync off after a profile restore. Syncing a restored library with the old state would send the old content
/// of the backup to other devices as new edits. Turning sync on again joins as a new device and merges instead.
/// </summary>
/// <remarks>
/// The marker is written first. While it exists sync does not run and the next start tries the reset again. Running
/// this several times is safe.
/// </remarks>
public static class SyncRestoreReset
{
    public const string PendingMarkerName = "restore-reset.pending";

    public static bool IsPending(string syncDirectory) => File.Exists(MarkerPath(syncDirectory));

    /// <summary>
    /// Throws when a file cannot be read, written or removed. The marker then stays for the next try. When the marker
    /// itself cannot be written nothing is changed and <see cref="IsPending"/> is false.
    /// </summary>
    public static async Task ApplyAsync(string syncDirectory, ISecretStore? secrets, CancellationToken cancellationToken = default)
    {
        if (!Directory.Exists(syncDirectory))
            return;

        var store = new SyncConfigStore(syncDirectory);
        if (store.Exists && store.Load() is { Enabled: true } config)
            store.Save(config with { Enabled = false, UserPaused = false, TurnedOffReason = SyncConfig.TurnedOffRestored });
        await File.WriteAllTextAsync(MarkerPath(syncDirectory), "", cancellationToken).ConfigureAwait(false);

        if (secrets is not null)
            await secrets.DeleteAsync(SyncFiles.RingSecretKey, cancellationToken).ConfigureAwait(false);
        SyncFiles.DeleteState(syncDirectory);
        File.Delete(MarkerPath(syncDirectory));
    }

    private static string MarkerPath(string syncDirectory) => Path.Combine(syncDirectory, PendingMarkerName);
}
