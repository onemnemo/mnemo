namespace Mnemo.Host.Assets;

/// <summary>Deleted image files stay on disk until the editing session closes and undo can still restore them.</summary>
public sealed class AssetSessionRegistry
{
    private readonly object _gate = new();
    private readonly HashSet<string> _open = new(StringComparer.Ordinal);

    public int ActiveCount
    {
        get
        {
            lock (_gate)
                return _open.Count;
        }
    }

    public string Open()
    {
        var sessionId = Guid.NewGuid().ToString("N");
        lock (_gate)
            _open.Add(sessionId);
        return sessionId;
    }

    /// <summary>Returns false for an unknown or already closed token.</summary>
    public bool Close(string sessionId)
    {
        lock (_gate)
            return _open.Remove(sessionId);
    }
}
