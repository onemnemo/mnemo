using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace Mnemo.Infrastructure.Services.Trash;

public interface IAssetCleanupStore
{
    /// <summary>Ordering by attempts stops one undeletable file from starving the jobs behind it. Nothing is dropped for failing too often.</summary>
    Task<IReadOnlyList<AssetCleanupJob>> ListPendingAsync(int limit, CancellationToken cancellationToken = default);

    Task<int> CountPendingAsync(CancellationToken cancellationToken = default);

    Task CompleteAsync(string jobId, CancellationToken cancellationToken = default);

    Task FailAsync(string jobId, string error, CancellationToken cancellationToken = default);
}
