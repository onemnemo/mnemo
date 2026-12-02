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
/// Sync for this process: what state it is in, the background runs, and the operations the
/// settings page asks for. Every change is pushed as a whole <see cref="SyncStatusDto"/>, and every
/// operation that changes sync goes through the run loop's command channel.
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
    private bool _confirmBulkDelete;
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
                // The host starts this service with the app, so an exception here would keep the app from opening.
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
                _pause = new SyncPauseDto(SyncWire.Pause(SyncPauseReason.SignedOut));
        }

        _options.Hints.Hinted += _loop.Changed;
        _loop.Start();
        if (config.Enabled)
            _loop.Trigger(SyncTrigger.Start);
        else if (connected)
            _ = ProbeInBackgroundAsync();
    }

    /// <summary>
    /// Whether this process may sync. A restore reset that did not finish is finished first, and sync
    /// stays off here while it cannot be, because running on that state would resend the backup.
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

    /// <summary>Changes the state under the lock, then pushes the new status and returns it.</summary>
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
        SyncRunCountsDto.From(_config.LastRun),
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
            // Waiting can fix a full drive or a refused size, and a damaged copy can be checked again by hand.
            if (_pause is not null)
            {
                return _pause.Reason switch
                {
                    "storageFull" or "changesTooLarge" => trigger is SyncTrigger.Manual or SyncTrigger.SlowTimer,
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
        // The hints a run's own applies raised are discarded when it ends, so a change timer they armed
        // has nothing left to send. It still looks for remote changes, standing in for any weaker trigger it absorbed.
        if (trigger == SyncTrigger.Changed && !_options.Hints.Any)
            trigger = SyncTrigger.RemoteTimer;
        if (await DatabasesBlockRunAsync(cancellationToken).ConfigureAwait(false) is { } blocked)
            return blocked;
        var confirm = false;
        var atOnce = ShowsAtOnce(trigger);
        Update(() =>
        {
            _running = atOnce;
            confirm = _confirmBulkDelete;
            _confirmBulkDelete = false;
        });

        var log = SyncRunLog.Start(trigger, _options.Account?.Transport);
        try
        {
            if (await RemoteCheckSettledAsync(trigger, log, confirm, cancellationToken).ConfigureAwait(false))
                return (SyncRunOutcome.Done, null);
            var session = await log.Steps.TimeAsync("resume", () => Link.ResumeAsync(Account.Transport, cancellationToken)).ConfigureAwait(false);
            var engine = BuildEngine(session, atOnce ? null : () => Update(() => _running = true));
            var result = await _planner.RunAsync(engine, trigger, cancellationToken, confirm).ConfigureAwait(false);
            foreach (var (kind, ids) in result.AppliedIds)
                _options.Hints.Discard(kind, ids, result.HintMark);
            _logger.Info(LogCategory, log.Finished(result));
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
            if (SyncAppliedDto.From(result) is { } applied)
                _events.Publish(new AppEvent(AppliedEvent, applied));
            return (SyncRunOutcome.Done, null);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            _baseline = null;
            lock (_gate)
            {
                _running = false;
                // A run a command cancelled has not used the yes, so the run that takes its place gets it.
                _confirmBulkDelete |= confirm;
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
                    if (pause.Reason == SyncWire.Pause(SyncPauseReason.SignedOut))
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
    }

    void ISyncRunHost.RunSettled(DateTimeOffset? nextRetryAt) =>
        Update(() => _nextRetryAt = nextRetryAt);
}
