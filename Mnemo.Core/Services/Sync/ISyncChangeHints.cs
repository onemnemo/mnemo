namespace Mnemo.Core.Services.Sync;

/// <summary>
/// Where stores say what they just wrote, so the next sync reads only that. A hint is only a hint:
/// one that never arrives is found by the slow full scan.
/// </summary>
public interface ISyncChangeHints
{
    /// <summary>Marks one entity of <paramref name="kind"/> as changed, or the whole kind when <paramref name="entityId"/> is null.</summary>
    void Changed(string kind, string? entityId = null);
}

public static class SyncChangeHintsExtensions
{
    /// <summary>Passes a hint on after a write committed, and drops it if the receiver fails, so a hint can never fail the write.</summary>
    public static void TryChanged(this ISyncChangeHints? hints, string kind, string? entityId = null)
    {
        if (hints is null)
            return;
        try
        {
            hints.Changed(kind, entityId);
        }
        catch (Exception)
        {
            // The full scan finds the edit anyway.
        }
    }
}
