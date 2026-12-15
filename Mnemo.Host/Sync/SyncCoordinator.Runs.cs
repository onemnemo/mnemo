using Mnemo.Infrastructure.Services.Sync.Crypto;
using Mnemo.Infrastructure.Services.Sync.Engine;
using Mnemo.Infrastructure.Services.Sync.State;

namespace Mnemo.Host.Sync;

public sealed partial class SyncCoordinator
{
    /// <summary>
    /// A remote check that found nothing saves the time of success at most this often. This keeps the file from being
    /// written on every poll.
    /// </summary>
    private static readonly TimeSpan SuccessSaveGap = TimeSpan.FromMinutes(10);

    private SqliteSyncStateStore? _stateStore;
    private SyncRemoteBaseline? _baseline;
    private DateTimeOffset? _successSavedAt;

    /// <summary>One store for the process. It checks the schema once and remembers what it saved.</summary>
    private SqliteSyncStateStore StateStore => _stateStore ??= new SqliteSyncStateStore(Link.StatePath);

    /// <summary>A run the user started shows at once. A background run only shows once it finds work.</summary>
    private static bool ShowsAtOnce(SyncTrigger trigger) => trigger is SyncTrigger.Start or SyncTrigger.Manual or SyncTrigger.Reconcile;

    /// <summary>Only the frequent remote timer may end at the cheap check. Every other trigger runs whole.</summary>
    internal static bool UsesRemoteCheck(SyncTrigger trigger) => trigger == SyncTrigger.RemoteTimer;

    private SyncEngine BuildEngine(LibrarySession session, Action? working) => new(
        Account.Transport,
        session,
        _options.Adapters(),
        StateStore,
        _time,
        Guid.NewGuid().ToString("N"),
        _options.Engine,
        _options.Assets,
        _options.PendingAssets,
        _options.Hints)
    {
        Working = working,
    };

    /// <summary>
    /// The remote timer first checks whether another device wrote something. It uses one listing and a few state
    /// fields. Returns true when nothing was written and no run is needed.
    /// </summary>
    /// <param name="confirmed">The confirmed deletes this run took. They are put back because the check does not use
    /// them.</param>
    private async Task<bool> RemoteCheckSettledAsync(SyncTrigger trigger, SyncRunLog log, bool confirm, CancellationToken cancellationToken)
    {
        if (!UsesRemoteCheck(trigger) || !File.Exists(Link.StatePath))
            return false;
        var baseline = _baseline;
        var needed = await log.Steps.TimeAsync(
            "remoteCheck",
            () => SyncRemoteCheck.NeedsRunAsync(Account.Transport, StateStore, _time, baseline, cancellationToken)).ConfigureAwait(false);
        if (needed)
            return false;

        _logger.Debug(LogCategory, log.NothingNew());
        var now = _time.GetUtcNow();
        SaveSuccessTime(now);
        lock (_gate)
        {
            _config = _config with { LastSuccessAt = now };
            _running = false;
            _error = null;
            _confirmBulkDelete |= confirm;
            _revision++;
        }
        return true;
    }

    private void SaveSuccessTime(DateTimeOffset now)
    {
        if (_successSavedAt is { } saved && now - saved < SuccessSaveGap)
            return;
        _configStore.Save(_config with { LastSuccessAt = now });
        _successSavedAt = now;
    }
}
