using Mnemo.Core.Models.Inbox;
using Mnemo.Core.Services;
using Mnemo.Host.Updates;

namespace Mnemo.Host.Inbox;

/// <summary>Writes what the host noticed into the inbox. A failure to write never fails the work that raised it.</summary>
public static class InboxSources
{
    private const string LogCategory = "App.Inbox";

    /// <summary>One row for an update the user can act on. A newer offer replaces the older row of its kind.</summary>
    public static Task UpdateOfferedAsync(IInboxService? inbox, ILoggerService logger, string kind, string version, string action) =>
        GuardAsync(inbox, logger, $"record {kind} in the inbox", async service =>
        {
            await service.ResolveKindAsync(kind).ConfigureAwait(false);
            var title = kind == InboxKinds.UpdateReady ? "Update ready" : "Update available";
            await service.AddAsync(new InboxItemDraft(kind, title, version, action, version)).ConfigureAwait(false);
        });

    /// <summary>One row for a failed check, download or apply. The detail is the error code, and a newer failure replaces the older row.</summary>
    public static Task UpdateFailedAsync(IInboxService? inbox, ILoggerService logger, string? code) =>
        GuardAsync(inbox, logger, $"record {InboxKinds.UpdateFailed} in the inbox", async service =>
        {
            await service.ResolveKindAsync(InboxKinds.UpdateFailed).ConfigureAwait(false);
            await service.AddAsync(new InboxItemDraft(InboxKinds.UpdateFailed, "Update failed", code, InboxKinds.OpenUpdatesAction)).ConfigureAwait(false);
        });

    /// <summary>Archives failed-update rows from an earlier run, except an apply failure the user has not read.</summary>
    public static Task UpdateFailedStaleAsync(IInboxService? inbox, ILoggerService logger) =>
        GuardAsync(inbox, logger, $"clear {InboxKinds.UpdateFailed} from the inbox", async service =>
        {
            var items = await service.ListAsync(InboxView.All).ConfigureAwait(false);
            foreach (var item in items.Where(i => i.Kind == InboxKinds.UpdateFailed && !(i.Detail == UpdateErrorCodes.ApplyFailed && i.ReadAt is null)))
                await service.ArchiveAsync(item.Id).ConfigureAwait(false);
        });

    /// <summary>One row for a note whose last write did not land. It names no note and carries the verdict only.</summary>
    public static Task SaveLostAsync(IInboxService? inbox, ILoggerService logger, string verdict) =>
        AddAsync(inbox, logger, new InboxItemDraft(InboxKinds.SaveLost, "A note was not saved", verdict));

    /// <summary>The update is no longer waiting, so its row has nothing left to offer.</summary>
    public static Task UpdateResolvedAsync(IInboxService? inbox, ILoggerService logger, string kind) =>
        GuardAsync(inbox, logger, $"clear {kind} from the inbox", service => service.ResolveKindAsync(kind));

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

    private static Task AddAsync(IInboxService? inbox, ILoggerService logger, InboxItemDraft draft) =>
        GuardAsync(inbox, logger, $"record {draft.Kind} in the inbox", service => service.AddAsync(draft));

    private static async Task GuardAsync(IInboxService? inbox, ILoggerService logger, string what, Func<IInboxService, Task> write)
    {
        if (inbox is null)
            return;

        try
        {
            await write(inbox).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            logger.Warning(LogCategory, $"Could not {what}: {ex.Message}");
        }
    }
}
