using Mnemo.Infrastructure.Services.Trash;

namespace Mnemo.Infrastructure.Tests.Trash;

internal sealed class RecordingTrashMaintenance : ITrashMaintenance
{
    public int ReconciliationRequests { get; private set; }

    public int AssetCleanupRequests { get; private set; }

    public void RequestReconciliation() => ReconciliationRequests++;

    public void RequestAssetCleanup() => AssetCleanupRequests++;
}
