namespace Mnemo.Core.Services.Sync;

/// <summary>An adapter that can read a few named entities without scanning its whole kind.</summary>
public interface ISyncPartialScanAdapter : ISyncEntityAdapter
{
    /// <summary>
    /// The live entities among <paramref name="entityIds"/>, with exactly the bodies the full scan
    /// gives. An id that is not returned is treated as gone.
    /// </summary>
    Task<IReadOnlyList<SyncEntity>> ScanAsync(IReadOnlySet<string> entityIds, CancellationToken cancellationToken);
}
