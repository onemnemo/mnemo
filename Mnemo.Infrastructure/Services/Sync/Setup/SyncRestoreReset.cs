using Mnemo.Core.Services.Sync;

namespace Mnemo.Infrastructure.Services.Sync.Setup;

/// <summary>
/// Turns sync off after a profile restore. A restored library synced against the old bookkeeping
/// would send the backup's content out as fresh edits; turning sync on again joins as a new device,
/// which merges instead. Sync is switched off and a marker written before anything is deleted, so a
/// failed delete leaves sync off and the marker tells the next start to finish the reset first.
/// Safe to run any number of times.
/// </summary>
public static class SyncRestoreReset
{
    public const string PendingMarkerName = "restore-reset.pending";

    public static bool IsPending(string syncDirectory) => File.Exists(MarkerPath(syncDirectory));

    /// <summary>Throws when a file cannot be removed; the marker then stays for the next try.</summary>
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
