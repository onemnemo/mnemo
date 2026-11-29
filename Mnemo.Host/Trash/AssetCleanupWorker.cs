using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Trash;

namespace Mnemo.Host.Trash;

/// <summary>The queue may hold owners this build lacks and files that are already gone.</summary>
public sealed class AssetCleanupWorker
{
    private const int BatchSize = 50;

    private readonly IAssetCleanupStore _store;
    private readonly Dictionary<string, IAssetCleanupOwner> _owners;
    private readonly ILoggerService _logger;

    public AssetCleanupWorker(IAssetCleanupStore store, IEnumerable<IAssetCleanupOwner> owners, ILoggerService logger)
    {
        _store = store;
        _logger = logger;
        _owners = owners.ToDictionary(o => o.Owner, StringComparer.Ordinal);
    }

    public async Task<int> RunAsync(CancellationToken cancellationToken = default)
    {
        var jobs = await _store.ListPendingAsync(BatchSize, cancellationToken).ConfigureAwait(false);
        var deleted = 0;

        foreach (var job in jobs)
        {
            cancellationToken.ThrowIfCancellationRequested();

            if (!_owners.TryGetValue(job.Owner, out var owner))
            {
                // Failing counts the attempt so the job moves behind jobs this build can act on.
                await FailAsync(job, $"No asset store named '{job.Owner}' in this build.", cancellationToken)
                    .ConfigureAwait(false);
                continue;
            }

            if (!owner.IsReady)
                continue;

            try
            {
                var outcome = await owner.DeleteIfUnreferencedAsync(job.Path, cancellationToken).ConfigureAwait(false);
                if (outcome == AssetCleanupOutcome.Deferred)
                {
                    await FailAsync(job, "The file was touched too recently to remove.", cancellationToken).ConfigureAwait(false);
                    continue;
                }

                // A still referenced file is not a failure because removing its last reference queues the job again.
                await _store.CompleteAsync(job.Id, cancellationToken).ConfigureAwait(false);
                if (outcome == AssetCleanupOutcome.Deleted)
                    deleted++;
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (Exception ex)
            {
                await FailAsync(job, ex.Message, cancellationToken).ConfigureAwait(false);
                _logger.Warning("Trash", $"Could not remove '{job.Path}' for '{job.Owner}': {ex.Message}");
            }
        }

        return deleted;
    }

    private Task FailAsync(AssetCleanupJob job, string error, CancellationToken cancellationToken) =>
        _store.FailAsync(job.Id, error, cancellationToken);
}
