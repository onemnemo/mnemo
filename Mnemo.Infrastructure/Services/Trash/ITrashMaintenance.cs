namespace Mnemo.Infrastructure.Services.Trash;

/// <summary>Both requests are advisory and only ask for a pass to run sooner.</summary>
public interface ITrashMaintenance
{
    /// <summary>The ledger row is left in a state that pass can resolve.</summary>
    void RequestReconciliation();

    /// <summary>Waiting for the next scheduled pass would only delay reclaiming disk.</summary>
    void RequestAssetCleanup();
}
