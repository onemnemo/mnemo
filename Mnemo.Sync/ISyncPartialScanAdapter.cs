namespace Mnemo.Sync;

/// <summary>An adapter that can read a few named entities without scanning its whole kind.</summary>
public interface ISyncPartialScanAdapter : ISyncEntityAdapter
{
    /// <summary>
    /// The live entities among <paramref name="entityIds"/> with exactly the bodies the full scan gives. An id that
    /// is not returned counts as deleted.
    /// </summary>
    Task<IReadOnlyList<SyncEntity>> ScanAsync(IReadOnlySet<string> entityIds, CancellationToken cancellationToken);

    /// <summary>
    /// The same read with the last synced body of each asked id the engine knows. <see
    /// cref="ISyncEntityAdapter.CountsAsDirectDelete"/> runs right after this scan and needs the body to find the
    /// parent of an entity that is gone.
    /// </summary>
    Task<IReadOnlyList<SyncEntity>> ScanAsync(
        IReadOnlySet<string> entityIds,
        IReadOnlyDictionary<string, string> lastKnownBodies,
        CancellationToken cancellationToken) => ScanAsync(entityIds, cancellationToken);
}
