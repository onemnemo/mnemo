using Mnemo.Core.Services.Sync;

namespace Mnemo.Infrastructure.Services.Sync.Assets;

/// <summary>The names of assets that are wanted but not downloaded yet, shared between the sync run and the image routes.</summary>
public sealed class SyncPendingAssets : ISyncPendingAssets
{
    private readonly object _gate = new();
    private HashSet<string> _names = new(StringComparer.Ordinal);

    public bool IsPending(string name)
    {
        lock (_gate)
            return _names.Contains(name);
    }

    public void Replace(IEnumerable<string> names)
    {
        var next = new HashSet<string>(names, StringComparer.Ordinal);
        lock (_gate)
            _names = next;
    }
}
