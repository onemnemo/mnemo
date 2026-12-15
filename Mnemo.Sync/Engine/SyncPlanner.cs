namespace Mnemo.Sync.Engine;

public enum SyncTrigger
{
    /// <summary>The app started, sync was switched on or a library was joined.</summary>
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

/// <summary>
/// Decides how much a run scans. The start, a manual sync and the slow timer read everything. A missed hint is
/// therefore only late. The remote timer reads nothing local and leaves the hints for a later run. The other
/// triggers read what was hinted.
/// </summary>
public sealed class SyncPlanner
{
    /// <summary>How often other devices' writes are looked for while no window is showing. A look that finds nothing costs one Drive request.</summary>
    public static readonly TimeSpan RemoteInterval = TimeSpan.FromSeconds(30);

    /// <summary>
    /// How often to look for writes of other devices while a window is showing. An edit made elsewhere then shows up
    /// within seconds.
    /// </summary>
    public static readonly TimeSpan VisibleRemoteInterval = TimeSpan.FromSeconds(5);

    public static readonly TimeSpan FullInterval = TimeSpan.FromMinutes(30);

    public static readonly TimeSpan ChangeDelay = TimeSpan.FromSeconds(3);

    private readonly SyncHints _hints;

    public SyncPlanner(SyncHints hints)
    {
        _hints = hints;
    }

    internal SyncScan Plan(SyncTrigger trigger) => PlanCore(trigger).Scan;

    /// <summary>
    /// Plans and runs one sync. If the run fails the hints it took are put back so the edits are still found.
    /// </summary>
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
