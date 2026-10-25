namespace Mnemo.Infrastructure.Services.Sync.Setup;

/// <summary>The counts of the last finished run, as the settings page shows them.</summary>
public sealed record SyncRunCounts(
    int Emitted,
    int Fetched,
    int Applied,
    int Merged,
    int Pending,
    int Quarantined,
    int Failed,
    int BlobsUploaded,
    int BlobsDownloaded,
    int BlobsWanted);

/// <summary>
/// Whether sync is on for this device and what it last did. Kept in its own file rather than as a
/// setting, because settings travel in backups and sync between devices, and this must do neither.
/// </summary>
public sealed record SyncConfig
{
    public const string GoogleDrive = "google-drive";

    /// <summary>The reason a restored backup turned sync off.</summary>
    public const string TurnedOffRestored = "restored";

    public bool Enabled { get; init; }

    public string Transport { get; init; } = GoogleDrive;

    public bool UserPaused { get; init; }

    public DateTimeOffset? LastSuccessAt { get; init; }

    public SyncRunCounts? LastRun { get; init; }

    /// <summary>Null, or <see cref="TurnedOffRestored"/> when a restore switched sync off.</summary>
    public string? TurnedOffReason { get; init; }
}
