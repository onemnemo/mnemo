using Mnemo.Core.Models.Inbox;
using Mnemo.Core.Services;

namespace Mnemo.Host.Inbox;

/// <summary>The kinds of item the host raises, so a producer and the client wording agree on the names.</summary>
public static class InboxKinds
{
    public const string UpdateReady = "update-ready";
    public const string UpdateAvailable = "update-available";
    public const string BackupFailed = "backup-failed";
    public const string ImportFailed = "import-failed";

    /// <summary>The action that restarts into a staged update.</summary>
    public const string RestartAction = "restart";

    /// <summary>The action that opens the updates page of the settings.</summary>
    public const string OpenUpdatesAction = "open-updates";
}

/// <summary>Writes what the host noticed into the inbox. A failure to write never fails the work that raised it.</summary>
public static class InboxSources
{
    private const string LogCategory = "App.Inbox";

    /// <summary>One row for an update the user can act on. A newer offer replaces the older row of its kind.</summary>
    public static async Task UpdateOfferedAsync(IInboxService? inbox, ILoggerService logger, string kind, string version, string action)
    {
        if (inbox is null)
            return;

        try
        {
            await inbox.ResolveKindAsync(kind).ConfigureAwait(false);
            var title = kind == InboxKinds.UpdateReady ? "Update ready" : "Update available";
            await inbox.AddAsync(new InboxItemDraft(kind, title, version, action, version)).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            logger.Warning(LogCategory, $"Could not record {kind} in the inbox: {ex.Message}");
        }
    }

    /// <summary>The update is no longer waiting, so its row has nothing left to offer.</summary>
    public static async Task UpdateResolvedAsync(IInboxService? inbox, ILoggerService logger, string kind)
    {
        if (inbox is null)
            return;

        try
        {
            await inbox.ResolveKindAsync(kind).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            logger.Warning(LogCategory, $"Could not clear {kind} from the inbox: {ex.Message}");
        }
    }

    /// <summary>The row carries no detail. The raw message can hold a path, so it stays in the log.</summary>
    public static Task BackupFailedAsync(IInboxService? inbox, ILoggerService logger, string message)
    {
        logger.Warning(LogCategory, $"Backup export failed: {message}");
        return AddAsync(inbox, logger, new InboxItemDraft(InboxKinds.BackupFailed, "Backup failed"));
    }

    /// <summary>One row for a whole batch. Its detail is how many failed, and the raw errors stay in the log.</summary>
    public static Task ImportFailedAsync(IInboxService? inbox, ILoggerService logger, IReadOnlyList<string> errors)
    {
        if (errors.Count == 0)
            return Task.CompletedTask;

        foreach (var error in errors)
            logger.Warning(LogCategory, $"Import failed: {error}");
        return AddAsync(inbox, logger, new InboxItemDraft(InboxKinds.ImportFailed, "Import failed", errors.Count.ToString(System.Globalization.CultureInfo.InvariantCulture)));
    }

    private static async Task AddAsync(IInboxService? inbox, ILoggerService logger, InboxItemDraft draft)
    {
        if (inbox is null)
            return;

        try
        {
            await inbox.AddAsync(draft).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            logger.Warning(LogCategory, $"Could not record {draft.Kind} in the inbox: {ex.Message}");
        }
    }
}
