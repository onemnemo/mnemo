namespace Mnemo.Sync.Setup;

/// <summary>The counts of the last finished run.</summary>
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
/// Whether sync is on for this device and what it last did. It has its own file and is not a setting because
/// settings are part of backups and sync between devices.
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

    /// <summary><see cref="TurnedOffRestored"/> when a restore switched sync off. Null otherwise.</summary>
    public string? TurnedOffReason { get; init; }
}
