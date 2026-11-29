using Mnemo.Core.Models.Inbox;
using Mnemo.Core.Services;
using Mnemo.Host.Updates;

namespace Mnemo.Host.Inbox;

/// <summary>Writes what the host noticed into the inbox. A failed write never fails the work that raised it.</summary>
public static class InboxSources
{
    private const string LogCategory = "App.Inbox";

    /// <summary>A newer offer replaces the older row of its kind.</summary>
    public static Task UpdateOfferedAsync(IInboxService? inbox, ILoggerService logger, string kind, string version, string action) =>
        GuardAsync(inbox, logger, $"record {kind} in the inbox", async service =>
        {
            await service.ResolveKindAsync(kind).ConfigureAwait(false);
            var title = kind == InboxKinds.UpdateReady ? "Update ready" : "Update available";
            await service.AddAsync(new InboxItemDraft(kind, title, version, action, version)).ConfigureAwait(false);
        });

    /// <summary>A newer failure replaces the older row.</summary>
    public static Task UpdateFailedAsync(IInboxService? inbox, ILoggerService logger, string? code) =>
        GuardAsync(inbox, logger, $"record {InboxKinds.UpdateFailed} in the inbox", async service =>
        {
            await service.ResolveKindAsync(InboxKinds.UpdateFailed).ConfigureAwait(false);
            await service.AddAsync(new InboxItemDraft(InboxKinds.UpdateFailed, "Update failed", code, InboxKinds.OpenUpdatesAction)).ConfigureAwait(false);
        });

    /// <summary>An apply failure the user has not read is kept.</summary>
    public static Task UpdateFailedStaleAsync(IInboxService? inbox, ILoggerService logger) =>
        GuardAsync(inbox, logger, $"clear {InboxKinds.UpdateFailed} from the inbox", async service =>
        {
            var items = await service.ListAsync(InboxView.All).ConfigureAwait(false);
            foreach (var item in items.Where(i => i.Kind == InboxKinds.UpdateFailed && !(i.Detail == UpdateErrorCodes.ApplyFailed && i.ReadAt is null)))
                await service.ArchiveAsync(item.Id).ConfigureAwait(false);
        });

    /// <summary>It names no note and holds the verdict only.</summary>
    public static Task SaveLostAsync(IInboxService? inbox, ILoggerService logger, string verdict) =>
        AddAsync(inbox, logger, new InboxItemDraft(InboxKinds.SaveLost, "A note was not saved", verdict));

    public static Task UpdateResolvedAsync(IInboxService? inbox, ILoggerService logger, string kind) =>
        GuardAsync(inbox, logger, $"clear {kind} from the inbox", service => service.ResolveKindAsync(kind));

    /// <summary>The row has no detail because the raw message can hold a path.</summary>
    public static Task BackupFailedAsync(IInboxService? inbox, ILoggerService logger, string message)
    {
        logger.Warning(LogCategory, $"Backup export failed: {message}");
        return AddAsync(inbox, logger, new InboxItemDraft(InboxKinds.BackupFailed, "Backup failed"));
    }

    /// <summary>The raw errors stay in the log and the row holds only the count.</summary>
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
