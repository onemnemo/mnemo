namespace Mnemo.Host.Assets;

public interface IAssetReferenceSource
{
    /// <summary>Sweeps never delete against a corpus that is not ready.</summary>
    bool IsReady { get; }

    /// <summary>Returns full asset ids or bare ids with no extension. A file is kept when either form matches.</summary>
    Task<IReadOnlyCollection<string>> CollectReferencedIdsAsync(CancellationToken cancellationToken = default);
}
