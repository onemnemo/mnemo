using Mnemo.Sync.Crypto;
using Mnemo.Sync.Engine;
using Mnemo.Sync.State;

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
    private static bool ShowsAtOnce(SyncTrigger trigger) => trigger is SyncTrigger.Start or SyncTrigger.Manual;

    /// <summary>Only the frequent remote timer may end at the cheap check. Every other trigger runs whole.</summary>
    internal static bool UsesRemoteCheck(SyncTrigger trigger) => trigger == SyncTrigger.RemoteTimer;

    /// <summary>
    /// Stops a run while the profile has a database because the note scan would send its row notes to other devices.
    /// Returns null when the run may go ahead. When the check itself fails the run fails too and is tried again
    /// later.
    /// </summary>
    private async Task<(SyncRunOutcome Outcome, TimeSpan? RetryAfter)?> DatabasesBlockRunAsync(CancellationToken cancellationToken)
    {
        bool exist;
        try
        {
            exist = await _options.DatabasesExist(cancellationToken).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            return (SyncRunOutcome.Cancelled, null);
        }
        catch (Exception ex)
        {
            var (outcome, retryAfter, _, error) = await ClassifyAsync(ex).ConfigureAwait(false);
            lock (_gate)
            {
                _running = false;
                _error = error;
                _revision++;
            }
            return (outcome, retryAfter);
        }

        lock (_gate)
        {
            if (!exist)
            {
                if (_pause?.Reason == SyncWire.DatabasesExist)
                {
                    _pause = null;
                    _revision++;
                }
                return null;
            }

            _running = false;
            _pause = new SyncPauseDto(SyncWire.DatabasesExist);
            _error = null;
            _revision++;
        }
        return (SyncRunOutcome.Stopped, null);
    }

    private SyncEngine BuildEngine(LibrarySession session, Action? working = null, Action<IReadOnlyDictionary<string, IReadOnlyList<string>>>? applied = null) => new(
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
        Applied = applied,
    };

    /// <summary>
    /// The remote timer first checks whether another device wrote something. It uses one listing and a few state
    /// fields. Returns true when nothing was written and no run is needed.
    /// </summary>
    /// <param name="confirmed">The confirmed deletes this run took. They are put back because the check does not use
    /// them.</param>
    private async Task<bool> RemoteCheckSettledAsync(SyncTrigger trigger, SyncRunLog log, IReadOnlyDictionary<string, int> confirmed, CancellationToken cancellationToken)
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
            _confirmedDeletes = confirmed;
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
