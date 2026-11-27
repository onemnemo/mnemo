namespace Mnemo.Host.Inbox;

/// <summary>The kinds of item the host raises, so a producer and the client wording agree on the names.</summary>
public static class InboxKinds
{
    public const string UpdateReady = "update-ready";
    public const string UpdateAvailable = "update-available";
    public const string BackupFailed = "backup-failed";
    public const string ImportFailed = "import-failed";
    public const string UpdateFailed = "update-failed";
    public const string SaveLost = "save-lost";

    /// <summary>The kinds the web may report through the inbox endpoint. The host owns the rest.</summary>
    public static readonly IReadOnlySet<string> WebReported = new HashSet<string>(StringComparer.Ordinal)
    {
        "restore-failed",
        "layout-save-failed",
        "legacy-install",
        "error",
    };

    /// <summary>The action that restarts into a staged update.</summary>
    public const string RestartAction = "restart";

    /// <summary>The action that opens the updates page of the settings.</summary>
    public const string OpenUpdatesAction = "open-updates";
}
