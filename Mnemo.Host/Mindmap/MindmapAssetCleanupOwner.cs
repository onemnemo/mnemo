using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Services.Mindmap;

namespace Mnemo.Host.Mindmap;

public sealed class MindmapAssetCleanupOwner : IAssetCleanupOwner
{
    public string Owner => MindmapAssetReferences.AssetOwner;

    public bool IsReady => true;

    public Task<AssetCleanupOutcome> DeleteIfUnreferencedAsync(string path, CancellationToken cancellationToken = default) =>
        Task.FromResult(AssetCleanupOutcome.Missing);
}
