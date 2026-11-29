namespace Mnemo.Infrastructure.Services.Trash;

public sealed class NullTrashMaintenance : ITrashMaintenance
{
    public static readonly NullTrashMaintenance Instance = new();

    /// <inheritdoc />
    public void RequestReconciliation()
    {
    }

    /// <inheritdoc />
    public void RequestAssetCleanup()
    {
    }
}
