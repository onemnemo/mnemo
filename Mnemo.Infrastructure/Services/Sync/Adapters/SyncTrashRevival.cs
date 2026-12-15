using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Sync.Adapters;

/// <summary>
/// Brings an item back from the local trash when this device deleted it while another device edited it. The edit
/// wins. If the item stayed in the trash, this device would send the delete again.
/// </summary>
internal static class SyncTrashRevival
{
    /// <summary>
    /// Restores the item when it has its own trash entry. Returns false when it has none. One example is an item held
    /// because its folder went to the trash.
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
