using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Trash;

namespace Mnemo.Core.Services;

/// <remarks>Nothing fallible may run once a change is committed.</remarks>
public interface ITrashSource
{
    /// <summary>Two sources may not claim the same kind.</summary>
    string Kind { get; }

    bool SupportsBulkCapture => false;

    Task<TrashSnapshot?> PrepareAsync(string itemId, CancellationToken cancellationToken = default);

    async Task<IReadOnlyDictionary<string, TrashSnapshot>> PrepareManyAsync(
        IReadOnlyCollection<string> itemIds,
        CancellationToken cancellationToken = default)
    {
        var prepared = new Dictionary<string, TrashSnapshot>(StringComparer.Ordinal);
        foreach (var itemId in itemIds)
        {
            if (await PrepareAsync(itemId, cancellationToken).ConfigureAwait(false) is { } snapshot)
                prepared[itemId] = snapshot;
        }

        return prepared;
    }

    /// <remarks>Idempotent for the same entry id.</remarks>
    Task<TrashSnapshot?> CaptureAsync(string itemId, string entryId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Captures the item without the items that would go with it. The same as <see cref="CaptureAsync"/> for a kind
    /// that has none.
    /// </summary>
    Task<TrashSnapshot?> CaptureAloneAsync(string itemId, string entryId, CancellationToken cancellationToken = default) =>
        CaptureAsync(itemId, entryId, cancellationToken);

    async Task<IReadOnlyDictionary<string, TrashSnapshot>> CaptureManyAsync(
        IReadOnlyDictionary<string, string> entryIdsByItem,
        CancellationToken cancellationToken = default)
    {
        var captured = new Dictionary<string, TrashSnapshot>(StringComparer.Ordinal);
        foreach (var (itemId, entryId) in entryIdsByItem)
        {
            if (await CaptureAsync(itemId, entryId, cancellationToken).ConfigureAwait(false) is { } snapshot)
                captured[itemId] = snapshot;
        }

        return captured;
    }

    /// <remarks>Content is never reinserted and schedules and timestamps survive.</remarks>
    Task<TrashRestore> RestoreAsync(
        string entryId,
        TrashRestoreTarget? target = null,
        CancellationToken cancellationToken = default);

    /// <remarks>Idempotent. Nothing is mutated when another entry's rows are in the cascade.</remarks>
    Task<TrashPurge> PurgeAsync(string entryId, CancellationToken cancellationToken = default);

    Task<bool> HoldsAsync(string entryId, CancellationToken cancellationToken = default);

    Task<IReadOnlyCollection<string>> HeldEntryIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>Reconciliation only. Clears marks on rows that no ledger entry explains.</summary>
    Task ReleaseAsync(IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken = default);
}
