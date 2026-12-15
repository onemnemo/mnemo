namespace Mnemo.Sync;

/// <summary>
/// Stores report here what they just wrote so the next sync reads only that. A lost hint does no harm because the
/// slow full scan finds the edit.
/// </summary>
public interface ISyncChangeHints
{
    /// <summary>
    /// Marks one entity of <paramref name="kind"/> as changed. The whole kind is marked when <paramref
    /// name="entityId"/> is null.
    /// </summary>
    void Changed(string kind, string? entityId = null);
}

public static class SyncChangeHintsExtensions
{
    /// <summary>
    /// Passes a hint on after a write committed. A receiver that fails is ignored so a hint never fails the write.
    /// </summary>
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
