namespace Mnemo.Host.Inbox;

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

    public const string RestartAction = "restart";

    public const string OpenUpdatesAction = "open-updates";
}
