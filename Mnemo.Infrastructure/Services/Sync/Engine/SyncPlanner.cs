namespace Mnemo.Infrastructure.Services.Sync.Engine;

public enum SyncTrigger
{
    /// <summary>The app started or sync was switched on.</summary>
    Start,

    /// <summary>The user asked for a sync.</summary>
    Manual,

    /// <summary>A library was joined or the cloud copy was reconciled.</summary>
    Reconcile,

    /// <summary>The slow timer that re-reads everything in case an event was missed.</summary>
    SlowTimer,

    /// <summary>The short timer that only looks for changes from other devices.</summary>
    RemoteTimer,

    /// <summary>The window got focus.</summary>
    Focus,

    /// <summary>The network came back.</summary>
    Network,

    /// <summary>A store reported a change and the debounce ran out.</summary>
    Changed,
}

/// <summary>Collects which kinds and entities store events say changed, until a run takes them.</summary>
public sealed class SyncHints
{
    /// <summary>Past this many ids a kind is read whole, which is cheaper than a long id list.</summary>
    public const int MaxIdsPerKind = 1000;

    private readonly object _lock = new();
    private readonly Dictionary<string, HashSet<string>?> _kinds = new(StringComparer.Ordinal);

    public bool Any
    {
        get
        {
            lock (_lock)
                return _kinds.Count > 0;
        }
    }

    /// <summary>Marks one entity as changed, or the whole kind when <paramref name="entityId"/> is null.</summary>
    public void Hint(string kind, string? entityId = null)
    {
        lock (_lock)
            Add(kind, entityId is null ? null : new[] { entityId });
    }

    /// <summary>Everything hinted since the last take, a null set meaning the whole kind.</summary>
    public IReadOnlyDictionary<string, IReadOnlySet<string>?> Take()
    {
        lock (_lock)
        {
            var taken = _kinds.ToDictionary(k => k.Key, k => (IReadOnlySet<string>?)k.Value, StringComparer.Ordinal);
            _kinds.Clear();
            return taken;
        }
    }

    /// <summary>Puts hints back, for a run that failed before it could scan them.</summary>
    public void Restore(IReadOnlyDictionary<string, IReadOnlySet<string>?> hints)
    {
        lock (_lock)
        {
            foreach (var (kind, ids) in hints)
                Add(kind, ids);
        }
    }

    private void Add(string kind, IEnumerable<string>? ids)
    {
        if (ids is null)
        {
            _kinds[kind] = null;
            return;
        }
        if (_kinds.TryGetValue(kind, out var known) && known is null)
            return;
        known ??= new HashSet<string>(StringComparer.Ordinal);
        known.UnionWith(ids);
        _kinds[kind] = known.Count > MaxIdsPerKind ? null : known;
    }
}

/// <summary>
/// Decides how much a run scans. Events are only hints, so a missed one costs nothing: the start,
/// a manual sync, a reconcile and the slow timer read everything, the remote timer reads nothing
/// local and leaves the hints for a later run, and the other triggers read what was hinted.
/// </summary>
public sealed class SyncPlanner
{
    public static readonly TimeSpan RemoteInterval = TimeSpan.FromMinutes(5);

    public static readonly TimeSpan FullInterval = TimeSpan.FromMinutes(30);

    public static readonly TimeSpan ChangeDelay = TimeSpan.FromSeconds(3);

    private readonly SyncHints _hints;

    public SyncPlanner(SyncHints hints)
    {
        _hints = hints;
    }

    internal SyncScan Plan(SyncTrigger trigger) => PlanCore(trigger).Scan;

    /// <summary>Plans and runs one sync. If the run fails, the hints it took go back so the edits are still found.</summary>
    public async Task<SyncRunResult> RunAsync(SyncEngine engine, SyncTrigger trigger, CancellationToken cancellationToken, bool confirmBulkDelete = false)
    {
        var (scan, taken) = PlanCore(trigger);
        try
        {
            return await engine.SyncOnceAsync(cancellationToken, confirmBulkDelete, scan).ConfigureAwait(false);
        }
        catch
        {
            _hints.Restore(taken);
            throw;
        }
    }

    private (SyncScan Scan, IReadOnlyDictionary<string, IReadOnlySet<string>?> Taken) PlanCore(SyncTrigger trigger)
    {
        if (trigger == SyncTrigger.RemoteTimer)
            return (SyncScan.None, new Dictionary<string, IReadOnlySet<string>?>());
        var taken = _hints.Take();
        if (trigger is SyncTrigger.Start or SyncTrigger.Manual or SyncTrigger.Reconcile or SyncTrigger.SlowTimer)
            return (SyncScan.Full, taken);
        return (taken.Count > 0 ? SyncScan.Hinted(taken) : SyncScan.None, taken);
    }
}
