using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Trash;

namespace Mnemo.Core.Services;

/// <summary>Only permanent destruction asks the user to confirm.</summary>
public interface ITrashService
{
    /// <summary>Rows of other kinds are kept and shown as unavailable.</summary>
    IReadOnlyCollection<string> RegisteredKinds { get; }

    /// <summary>Already held items keep their batch id and expiry.</summary>
    Task<TrashAction> DeleteAsync(
        IReadOnlyCollection<TrashDeleteRequest> items,
        CancellationToken cancellationToken = default);

    Task<TrashPage> ListAsync(TrashListQuery query, CancellationToken cancellationToken = default);

    Task<int> CountAsync(CancellationToken cancellationToken = default);

    Task<IReadOnlyDictionary<string, int>> CountByKindAsync(CancellationToken cancellationToken = default);

    /// <summary>An entry that needs a destination stays held while the others return.</summary>
    Task<IReadOnlyList<TrashRestoreResult>> RestoreAsync(
        IReadOnlyCollection<string> entryIds,
        TrashRestoreTarget? target = null,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<TrashRestoreResult>> RestoreBatchAsync(
        string batchId,
        CancellationToken cancellationToken = default);

    Task<TrashPurgeResult> PurgeAsync(string entryId, CancellationToken cancellationToken = default);

    /// <summary>Oldest first. A child is destroyed before the parent that contained it.</summary>
    Task<TrashEmptyResult> EmptyAsync(CancellationToken cancellationToken = default);

    Task<int> SweepExpiredAsync(CancellationToken cancellationToken = default);

    /// <summary>Completes before the trash becomes available.</summary>
    Task ReconcileAsync(CancellationToken cancellationToken = default);
}
