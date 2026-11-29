using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Trash;

namespace Mnemo.Infrastructure.Services.Trash;

/// <summary>The operation protocol lives one layer up because a source transaction must never run inside a ledger one.</summary>
public interface ITrashStore
{
    Task InitializeAsync(CancellationToken cancellationToken = default);

    Task<TrashEntry?> FindByItemAsync(string kind, string itemId, CancellationToken cancellationToken = default);

    Task<IReadOnlyDictionary<string, TrashEntry>> FindByItemsAsync(
        string kind,
        IReadOnlyCollection<string> itemIds,
        CancellationToken cancellationToken = default);

    Task<TrashEntry?> GetAsync(string entryId, CancellationToken cancellationToken = default);

    /// <summary>Writes a new row. Fails when the item already has an entry.</summary>
    Task InsertAsync(TrashEntry entry, CancellationToken cancellationToken = default);

    Task InsertManyAsync(IReadOnlyCollection<TrashEntry> entries, CancellationToken cancellationToken = default);

    Task PromoteAsync(string entryId, TrashSnapshot snapshot, CancellationToken cancellationToken = default);

    Task PromoteManyAsync(
        IReadOnlyDictionary<string, TrashSnapshot> snapshotsByEntry,
        CancellationToken cancellationToken = default);

    Task SetStateAsync(string entryId, TrashEntryState state, CancellationToken cancellationToken = default);

    Task RemoveAsync(string entryId, CancellationToken cancellationToken = default);

    Task RemoveManyAsync(IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken = default);

    /// <summary>Request one more row than needed to learn whether a next page exists.</summary>
    Task<IReadOnlyList<TrashEntry>> ListHeldAsync(
        string? cursor,
        int limit,
        string? kind,
        string? query,
        CancellationToken cancellationToken = default);

    Task<int> CountHeldAsync(CancellationToken cancellationToken = default);

    /// <summary>Counts the entries held for each kind. A kind with nothing held is absent.</summary>
    Task<IReadOnlyDictionary<string, int>> CountHeldByKindAsync(CancellationToken cancellationToken = default);

    Task<IReadOnlyList<TrashEntry>> ListByKindAsync(string kind, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<TrashEntry>> ListHeldByBatchAsync(string batchId, CancellationToken cancellationToken = default);

    /// <summary>Ordered oldest first so a child is destroyed before its parent.</summary>
    Task<IReadOnlyList<TrashEntry>> ListOldestHeldAsync(int limit, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<TrashEntry>> ListExpiredAsync(
        DateTimeOffset now,
        int limit,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<TrashEntry>> ListAllAsync(CancellationToken cancellationToken = default);
}
