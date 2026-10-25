namespace Mnemo.Core.Services.Sync;

/// <summary>An adapter that can read a few named entities without scanning its whole kind.</summary>
public interface ISyncPartialScanAdapter : ISyncEntityAdapter
{
    /// <summary>
    /// The live entities among <paramref name="entityIds"/>, with exactly the bodies the full scan
    /// gives. An id that is not returned is treated as gone.
    /// </summary>
    Task<IReadOnlyList<SyncEntity>> ScanAsync(IReadOnlySet<string> entityIds, CancellationToken cancellationToken);

    /// <summary>
    /// The same read, given the last synced body of each asked id the engine knows. An entity that
    /// is gone from the store leaves only that body to say what it belonged to, which
    /// <see cref="ISyncEntityAdapter.CountsAsDirectDelete"/> needs right after this scan.
    /// </summary>
    Task<IReadOnlyList<SyncEntity>> ScanAsync(
        IReadOnlySet<string> entityIds,
        IReadOnlyDictionary<string, string> lastKnownBodies,
        CancellationToken cancellationToken) => ScanAsync(entityIds, cancellationToken);
}
