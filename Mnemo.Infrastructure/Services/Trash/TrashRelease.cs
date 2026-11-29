using System;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Trash;

/// <summary>The source clears its marks before the ledger row is removed. The reverse order would leave hidden content with nothing to explain it.</summary>
internal static class TrashRelease
{
    /// <summary>Reports what actually happened to the entry.</summary>
    public static async Task<TrashRestoreResult> PutBackAsync(
        TrashContext context,
        string entryId,
        TrashRestoreTarget? target,
        CancellationToken cancellationToken)
    {
        var entry = await context.Store.GetAsync(entryId, cancellationToken).ConfigureAwait(false);

        // Only a held row can be restored here.
        if (entry is null || entry.State != TrashEntryState.Held)
            return NotRecoverable(entryId, entry);

        var source = context.Sources.Resolve(entry.Kind);

        TrashRestore restore;
        try
        {
            restore = await source.RestoreAsync(entry.Id, target, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            var holds = await TrashProbe.HoldsAsync(context, source, entry.Id, cancellationToken).ConfigureAwait(false);
            if (holds is null)
            {
                context.Logger.Error("Trash", $"Restore of entry {entry.Id} left its state unresolved.", ex);
                throw new TrashSourceUnavailableException(entry.Kind, ex);
            }

            if (holds.Value)
                throw;

            // The commit landed before the failure. The content is already back.
            await context.Store.RemoveAsync(entry.Id, cancellationToken).ConfigureAwait(false);
            return new TrashRestoreResult(
                entry.Id,
                entry.Kind,
                entry.ItemId,
                entry.Title,
                TrashRestoreOutcome.Restored);
        }

        if (restore.Outcome is TrashRestoreOutcome.Restored
            or TrashRestoreOutcome.Rooted
            or TrashRestoreOutcome.Missing)
        {
            await context.Store.RemoveAsync(entry.Id, cancellationToken).ConfigureAwait(false);
        }

        return new TrashRestoreResult(
            entry.Id,
            entry.Kind,
            entry.ItemId,
            entry.Title,
            restore.Outcome,
            restore.DestinationId,
            restore.DestinationName);
    }

    private static TrashRestoreResult NotRecoverable(string entryId, TrashEntry? entry) => new(
        entryId,
        entry?.Kind ?? string.Empty,
        entry?.ItemId ?? string.Empty,
        entry?.Title ?? string.Empty,
        TrashRestoreOutcome.Missing);
}
