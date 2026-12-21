using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Trash;

namespace Mnemo.Host.Databases;

/// <summary>Puts a database whose block was deleted in the trash, as a page that holds it.</summary>
public static class DatabaseTrash
{
    /// <summary>Null when there is nothing to take. Runs to the end once started, so a request that is closed early does not leave the new page in the library.</summary>
    public static async Task<TrashAction?> TakeAsync(IDatabaseStore databases, ITrashService trash, string databaseId)
    {
        if (await databases.MoveToHolderAsync(databaseId, CancellationToken.None).ConfigureAwait(false) is not { } holderId)
            return null;
        var action = await trash.DeleteAsync([new TrashDeleteRequest(NoteTrashSource.TrashKind, holderId)], CancellationToken.None).ConfigureAwait(false);
        if (!await databases.IsLiveAsync(databaseId, CancellationToken.None).ConfigureAwait(false))
            return action;

        // An undo put the block back meanwhile, so the note has the database again and the new page has nothing.
        foreach (var entry in action.Entries)
            await trash.PurgeAsync(entry.Id, CancellationToken.None).ConfigureAwait(false);
        return null;
    }

    /// <summary>
    /// Takes the databases an earlier run left without a block: cut and never pasted, typed over, or deleted
    /// right before the app closed. Runs after the repair, which is what makes the block flags right.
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
            foreach (var id in await databases.ListDroppedAsync(startedAt, cancellationToken).ConfigureAwait(false))
            {
                cancellationToken.ThrowIfCancellationRequested();
                try
                {
                    if (await TakeAsync(databases, trash, id).ConfigureAwait(false) is not null)
                        taken++;
                }
                catch (Exception ex)
                {
                    logger.Error("Databases", $"Moving database {id}, which has no page, to the trash failed.", ex);
                }
            }

            if (taken > 0)
                logger.Info("Databases", $"Databases with no page moved to the trash: {taken}.");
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
