using System;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Trash;

internal static class TrashProbe
{
    /// <summary>Null means the source could not say. That leaves the row unresolved and books a reconciliation pass.</summary>
    public static async Task<bool?> HoldsAsync(
        TrashContext context,
        ITrashSource source,
        string entryId,
        CancellationToken cancellationToken)
    {
        try
        {
            return await source.HoldsAsync(entryId, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            context.Logger.Error(
                "Trash",
                $"Source '{source.Kind}' could not report ownership of entry {entryId}.",
                ex);
            context.Maintenance.RequestReconciliation();
            return null;
        }
    }
}
