using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Enums;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Trash;

namespace Mnemo.Host.Databases;

/// <summary>Puts a database whose block was deleted in the trash as a page that holds it.</summary>
public static class DatabaseTrash
{
    /// <summary>
    /// Null when there is nothing to take. Runs to the end once started. A request that is closed early then does not
    /// leave the new page in the library. The page stays there when the trash fails twice or the app stops first.
    /// Nothing is lost because the page holds the database.
    /// </summary>
    public static async Task<TrashAction?> TakeAsync(IDatabaseStore databases, ITrashService trash, ILoggerService logger, string databaseId)
    {
        if (await databases.MoveToHolderAsync(databaseId, CancellationToken.None).ConfigureAwait(false) is not { } holderId)
            return null;
        TrashDeleteRequest[] page = [new(NoteTrashSource.TrashKind, holderId)];
        TrashAction action;
        try
        {
            action = await trash.DeleteAsync(page, CancellationToken.None).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            logger.Log(LogLevel.Warning, "Databases", $"Moving the page of deleted database {databaseId} to the trash failed and is tried once more.", ex);
            action = await trash.DeleteAsync(page, CancellationToken.None).ConfigureAwait(false);
        }

        if (!await databases.IsLiveAsync(databaseId, CancellationToken.None).ConfigureAwait(false))
            return action;

        // An undo put the block back meanwhile. The note has the database again and the new page holds nothing.
        foreach (var entry in action.Entries)
            await trash.PurgeAsync(entry.Id, CancellationToken.None).ConfigureAwait(false);
        return null;
    }

    /// <summary>
    /// Handles the databases that an earlier run left without a block. This happens when a block was cut and never
    /// pasted, typed over or deleted right before the app closed. One with content goes to the trash and an empty one
    /// is removed. Runs after the repair because the repair sets the block flags right.
    /// </summary>
    public static async Task SweepAsync(IServiceProvider services, Task repaired, DateTimeOffset startedAt, CancellationToken cancellationToken)
    {
        var logger = services.GetRequiredService<ILoggerService>();
        try
        {
            await repaired.WaitAsync(cancellationToken).ConfigureAwait(false);
            await services.GetRequiredService<TrashMaintenance>().Ready.WaitAsync(cancellationToken).ConfigureAwait(false);

            var databases = services.GetRequiredService<IDatabaseStore>();
            var trash = services.GetRequiredService<ITrashService>();
            var taken = 0;
            var removed = 0;
            foreach (var id in await databases.ListDroppedAsync(startedAt, cancellationToken).ConfigureAwait(false))
            {
                cancellationToken.ThrowIfCancellationRequested();
                try
                {
                    if (await TakeAsync(databases, trash, logger, id).ConfigureAwait(false) is not null)
                        taken++;
                    else if (await databases.RemoveBlankAsync(id, startedAt, cancellationToken).ConfigureAwait(false))
                        removed++;
                }
                catch (Exception ex)
                {
                    logger.Error("Databases", $"Moving database {id}, which has no page, to the trash failed.", ex);
                }
            }

            if (taken > 0)
                logger.Info("Databases", $"Databases with no page moved to the trash: {taken}.");
            if (removed > 0)
                logger.Info("Databases", $"Databases with no page and no content removed: {removed}.");
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
        }
        catch (Exception ex)
        {
            logger.Error("Databases", "Moving databases with no page to the trash failed.", ex);
        }
    }
}
