using Microsoft.Extensions.Hosting;
using Mnemo.Core.Services;
using Mnemo.Sync;
using Mnemo.Host.Events;
using Mnemo.Sync.Crypto;
using Mnemo.Sync.Engine;
using Mnemo.Sync.Setup;
using Mnemo.Sync.State;

namespace Mnemo.Host.Sync;

/// <summary>
/// Sync for this process. It holds the state, runs in the background and serves the settings page. Every change is
/// pushed as a whole <see cref="SyncStatusDto"/>. Every operation that changes sync goes through the command channel
/// of the run loop.
/// </summary>
public sealed partial class SyncCoordinator : IHostedService, IAsyncDisposable, ISyncRunHost
{
    public const string StatusEvent = "sync-status";
    public const string AppliedEvent = "sync-applied";
    private const string LogCategory = "Sync";

    private readonly SyncCoordinatorOptions _options;
    private readonly IAppEventPublisher _events;
    private readonly ILoggerService _logger;
    private readonly TimeProvider _time;
    private readonly SyncConfigStore _configStore;
    private readonly SyncPlanner _planner;
    private readonly SyncLibraryLink? _link;
    private readonly SyncRunLoop _loop;
    private readonly object _gate = new();
    private readonly CancellationTokenSource _stopping = new();
    private static readonly TimeSpan DisposeWait = TimeSpan.FromSeconds(5);

    /// <summary>
    /// The log line of a run has the full count. The limit keeps a store that fails every record from filling the
    /// log.
    /// </summary>
    private const int LoggedFailures = 20;

    private SyncProcessLock? _processLock;
    private string _availability = SyncWire.NotConfigured;
    private SyncConfig _config = new();
    private bool _connected;
    private bool _signingIn;
    private CancellationTokenSource? _signIn;
    private string? _signInError;
    private SyncCloud _cloud = SyncCloud.Unknown;
    private SyncPauseDto? _pause;
    private bool _running;
    private bool _replacing;
    private SyncErrorDto? _error;
    private DateTimeOffset? _nextRetryAt;
    private int _quarantined;
    private long _revision;
    private static readonly IReadOnlyDictionary<string, int> NoDeletes = new Dictionary<string, int>();

    // The kinds and numbers the user agreed to for the next run. They are only in memory. A restart asks again.
    private IReadOnlyDictionary<string, int> _confirmedDeletes = NoDeletes;
    private LibrarySession? _candidate;

    public SyncCoordinator(SyncCoordinatorOptions options, IAppEventPublisher events, ILoggerService logger, TimeProvider time)
    {
        _options = options;
        _events = events;
        _logger = logger;
        _time = time;
        _configStore = new SyncConfigStore(options.SyncDirectory);
        _planner = new SyncPlanner(options.Hints);
        if (options.Secrets is not null)
            _link = new SyncLibraryLink(options.SyncDirectory, options.Secrets, options.Link);
        _loop = new SyncRunLoop(this, time, logger, options.Backoff);
    }

    private ISyncCloudAccount Account => _options.Account ?? throw new InvalidOperationException("No cloud account is configured.");

    private SyncLibraryLink Link => _link ?? throw new InvalidOperationException("No secret store is available.");

    public async Task StartAsync(CancellationToken cancellationToken)
    {
        var availability = await AvailabilityAsync(cancellationToken).ConfigureAwait(false);
        SyncStateLink? link = null;
        if (availability == SyncWire.Ready)
        {
            try
            {
                link = await Link.ReadLinkAsync(cancellationToken).ConfigureAwait(false);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // The host starts this service with the app. An exception here would keep the app from opening.
                _logger.Error(LogCategory, $"The sync state in {_options.SyncDirectory} cannot be read, so sync stays off.", ex);
                availability = SyncWire.Unsupported;
            }
        }

        if (availability != SyncWire.Ready)
        {
            _processLock?.Dispose();
            _processLock = null;
            lock (_gate)
                _availability = availability;
            _logger.Info(LogCategory, $"Sync is not running in this process: {availability}.");
            return;
        }

        var config = _configStore.Load();
        bool connected;
        try
        {
            connected = await Account.IsSignedInAsync(cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            _logger.Error(LogCategory, "Could not read the kept sign-in.", ex);
            connected = false;
        }
        lock (_gate)
        {
            _availability = SyncWire.Ready;
            _config = config;
            _connected = connected;
            _quarantined = link?.Quarantined ?? 0;
            if (config.Enabled && !connected)
                _pause = new SyncPauseDto(SyncWire.SignedOut);
        }

        _options.Hints.Hinted += _loop.Changed;
        _loop.Start();
        if (config.Enabled)
            _loop.Trigger(SyncTrigger.Start);
        else if (connected)
            _ = ProbeInBackgroundAsync();
    }

    /// <summary>
    /// Whether this process may sync. An unfinished restore reset is finished first. Sync stays off while that fails
    /// because a run on the old state would send the backup to other devices.
    /// </summary>
    private async Task<string> AvailabilityAsync(CancellationToken cancellationToken)
    {
        if (_options.Secrets is null)
            return SyncWire.Unsupported;
        if (_options.Account is null)
            return SyncWire.NotConfigured;

        switch (SyncProcessLock.TryAcquire(_options.SyncDirectory, out _processLock))
        {
            case SyncLockResult.Held:
                return SyncWire.OtherInstance;
            case SyncLockResult.Denied:
                _logger.Error(LogCategory, $"The sync lock in {_options.SyncDirectory} cannot be opened, so sync stays off.");
                return SyncWire.Unsupported;
        }
        if (_options.AnotherInstanceRunning())
            return SyncWire.OtherInstance;

        if (_options.RestoreUnfinished())
        {
            _logger.Error(LogCategory, "A profile restore could not turn sync off, so sync stays off until a later start does.");
            return SyncWire.Unsupported;
        }
        if (SyncRestoreReset.IsPending(_options.SyncDirectory))
        {
            try
            {
                await SyncRestoreReset.ApplyAsync(_options.SyncDirectory, _options.Secrets, cancellationToken).ConfigureAwait(false);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                _logger.Error(LogCategory, "The reset after a profile restore is still unfinished, so sync stays off.", ex);
                return SyncWire.Unsupported;
            }
        }
        return SyncWire.Ready;
    }

    public async Task StopAsync(CancellationToken cancellationToken)
    {
        _stopping.Cancel();
        _options.Hints.Hinted -= _loop.Changed;
        CancellationTokenSource? signIn;
        lock (_gate)
            signIn = _signIn;
        signIn?.Cancel();
        await _loop.StopAsync(cancellationToken).ConfigureAwait(false);
    }

    public async ValueTask DisposeAsync()
    {
        _options.Hints.Hinted -= _loop.Changed;
        _stopping.Cancel();
        using (var limit = new CancellationTokenSource(DisposeWait))
        {
            try
            {
                await _loop.StopAsync(limit.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                _logger.Warning(LogCategory, "A sync run did not stop in time while the app was closing.");
            }
        }
        await _loop.DisposeAsync().ConfigureAwait(false);
        _processLock?.Dispose();
        _processLock = null;
    }

    /// <summary>No run or command is in progress or waiting.</summary>
    internal bool IsQuiet => _loop.IsQuiet;

    public SyncStatusDto GetStatus()
    {
        lock (_gate)
            return Snapshot();
    }

    /// <summary>Changes the state under the lock, pushes the new status and returns it.</summary>
    private SyncStatusDto Update(Action change)
    {
        SyncStatusDto status;
        lock (_gate)
        {
            change();
            _revision++;
            status = Snapshot();
        }
        _events.Publish(new AppEvent(StatusEvent, status));
        return status;
    }

    private SyncStatusDto Snapshot() => new(
        _revision,
        _availability,
        StateName(),
        new SyncAccountDto(_connected),
        SyncWire.Cloud(_cloud),
        _signInError,
        _config.LastSuccessAt,
        _error is null || _running ? null : _nextRetryAt,
        _config.UserPaused,
        _config.TurnedOffReason,
        _pause,
        _config.LastRun,
        _running ? null : _error,
        _quarantined);

    private string StateName()
    {
        if (_availability != SyncWire.Ready)
            return SyncWire.Off;
        if (_signingIn)
            return SyncWire.SigningIn;
        if (_replacing)
            return SyncWire.Syncing;
        if (!_config.Enabled)
            return _connected ? SyncWire.NeedsLibrary : SyncWire.Off;
        if (_pause is not null)
            return SyncWire.Paused;
        if (_running)
            return SyncWire.Syncing;
        return _error is null ? SyncWire.Idle : SyncWire.Retrying;
    }

    bool ISyncRunHost.Accepts(SyncTrigger trigger)
    {
        lock (_gate)
        {
            if (_availability != SyncWire.Ready || !_config.Enabled || _signingIn || _replacing)
                return false;
            // A full drive or a refused size can be fixed by waiting. A damaged copy can be checked again by hand.
            if (_pause is not null)
            {
                return _pause.Reason switch
                {
                    SyncWire.StorageFull or SyncWire.ChangesTooLarge => trigger is SyncTrigger.Manual or SyncTrigger.SlowTimer,
                    SyncWire.DatabasesExist => trigger is SyncTrigger.Manual || (!_config.UserPaused && trigger is SyncTrigger.SlowTimer or SyncTrigger.Start),
                    SyncWire.CloudDamaged => trigger is SyncTrigger.Manual,
                    _ => false,
                };
            }
            return !_config.UserPaused || trigger == SyncTrigger.Manual;
        }
    }

    async Task<(SyncRunOutcome Outcome, TimeSpan? RetryAfter)> ISyncRunHost.RunAsync(SyncTrigger trigger, CancellationToken cancellationToken)
    {
        // The hints raised by the applies of a run are dropped when it ends. The change timer they started then has
        // nothing to send. It still looks for remote changes because it may have replaced a remote timer.
        if (trigger == SyncTrigger.Changed && !_options.Hints.Any)
            trigger = SyncTrigger.RemoteTimer;
        if (await DatabasesBlockRunAsync(cancellationToken).ConfigureAwait(false) is { } blocked)
            return blocked;
        var confirmed = NoDeletes;
        var atOnce = ShowsAtOnce(trigger);
        Update(() =>
        {
            _running = atOnce;
            confirmed = _confirmedDeletes;
            _confirmedDeletes = NoDeletes;
        });

        SyncAppliedDto? applied = null;
        var log = SyncRunLog.Start(trigger, _options.Account?.Transport);
        try
        {
            if (await RemoteCheckSettledAsync(trigger, log, confirmed, cancellationToken).ConfigureAwait(false))
                return (SyncRunOutcome.Done, null);
            var session = await log.Steps.TimeAsync("resume", () => Link.ResumeAsync(Account.Transport, cancellationToken)).ConfigureAwait(false);
            var engine = BuildEngine(session, atOnce ? null : () => Update(() => _running = true), ids => applied = SyncAppliedDto.From(ids));
            var result = await _planner.RunAsync(engine, trigger, cancellationToken, confirmed).ConfigureAwait(false);
            foreach (var (kind, ids) in result.AppliedIds)
                _options.Hints.Discard(kind, ids, result.HintMark);
            _logger.Info(LogCategory, log.Finished(result));
            foreach (var failure in result.Failures.Take(LoggedFailures))
                _logger.Warning(LogCategory, $"Could not apply {failure.Kind} {failure.EntityId} ({failure.Error}). The next run tries again.");
            _baseline = await SyncRemoteCheck.BaselineAsync(StateStore, session.Header, cancellationToken).ConfigureAwait(false);

            var config = _config with
            {
                LastSuccessAt = _time.GetUtcNow(),
                LastRun = new SyncRunCounts(result.Emitted, result.Fetched, result.Applied, result.Merged, result.Pending,
                    result.Quarantined, result.Failed, result.BlobsUploaded, result.BlobsDownloaded, result.BlobsWanted),
            };
            _configStore.Save(config);
            _successSavedAt = config.LastSuccessAt;
            lock (_gate)
            {
                _config = config;
                _running = false;
                _pause = null;
                _error = null;
                _quarantined = result.Quarantined;
                _revision++;
            }
            return (SyncRunOutcome.Done, null);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            _baseline = null;
            lock (_gate)
            {
                _running = false;
                // The run that takes the place of a cancelled one gets the confirmation.
                _confirmedDeletes = confirmed;
                _revision++;
            }
            return (SyncRunOutcome.Cancelled, null);
        }
        catch (Exception ex)
        {
            _logger.Info(LogCategory, log.Failed(ex));
            _baseline = null;
            var (outcome, retryAfter, pause, error) = await ClassifyAsync(ex).ConfigureAwait(false);
            lock (_gate)
            {
                _running = false;
                if (pause is not null)
                {
                    _pause = pause;
                    _error = null;
                    // The scan stopped before it recorded any delete. Dropping the confirmation here would make two
                    // kinds ask in turns forever.
                    if (pause.Reason == SyncWire.BulkDelete)
                        _confirmedDeletes = confirmed;
                    if (pause.Reason == SyncWire.SignedOut)
                        _connected = false;
                }
                else
                {
                    _error = error;
                }
                _revision++;
            }
            return (outcome, retryAfter);
        }
        finally
        {
            // Also runs after a failed or cancelled run because open views have to read what it wrote.
            if (applied is not null)
                _events.Publish(new AppEvent(AppliedEvent, applied));
        }
    }

    void ISyncRunHost.RunSettled(DateTimeOffset? nextRetryAt) =>
        Update(() => _nextRetryAt = nextRetryAt);
}
