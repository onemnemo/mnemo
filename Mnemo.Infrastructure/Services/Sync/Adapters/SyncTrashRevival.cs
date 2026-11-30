using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Sync.Adapters;

/// <summary>
/// Brings an item back out of the local trash when sync decides it lives. That happens when this
/// device deleted it while another device was still editing it: the edit wins, so the item has to
/// come back here too, or this device would read it as deleted and send the delete again.
/// </summary>
internal static class SyncTrashRevival
{
    /// <summary>
    /// Restores the item when an entry of its own kind holds it. False when no such entry exists,
    /// for example when the item is held only because a folder around it went to the trash.
    /// </summary>
    public static async Task<bool> RestoreOwnAsync(ITrashService trash, string kind, string itemId, CancellationToken cancellationToken)
    {
        string? cursor = null;
        do
        {
            var page = await trash.ListAsync(new TrashListQuery(cursor, 200, kind), cancellationToken).ConfigureAwait(false);
            var entry = page.Entries.Select(l => l.Entry).FirstOrDefault(e => e.Kind == kind && e.ItemId == itemId);
            if (entry is not null)
            {
                var results = await trash.RestoreAsync(new[] { entry.Id }, null, cancellationToken).ConfigureAwait(false);
                return results.Any(r => r.Outcome is TrashRestoreOutcome.Restored or TrashRestoreOutcome.Rooted);
            }
            cursor = page.NextCursor;
        }
        while (cursor is not null);
        return false;
    }
}
