using Microsoft.Extensions.Hosting;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Sync;
using Mnemo.Host.Events;
using Mnemo.Infrastructure.Services.Sync.Crypto;
using Mnemo.Infrastructure.Services.Sync.Engine;
using Mnemo.Infrastructure.Services.Sync.Setup;
using Mnemo.Infrastructure.Services.Sync.State;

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
                    SyncWire.CloudDamaged => trigger is SyncTrigger.Manual,
                    _ => false,
                };
            }
            return !_config.UserPaused || trigger == SyncTrigger.Manual;
        }
    }

    async Task<(SyncRunOutcome Outcome, TimeSpan? RetryAfter)> ISyncRunHost.RunAsync(SyncTrigger trigger, CancellationToken cancellationToken)
    {
        var confirm = false;
        Update(() =>
        {
            _running = true;
            confirm = _confirmBulkDelete;
            _confirmBulkDelete = false;
        });

        try
        {
            var session = await Link.ResumeAsync(Account.Transport, cancellationToken).ConfigureAwait(false);
            var engine = BuildEngine(session);
            var result = await _planner.RunAsync(engine, trigger, cancellationToken, confirm).ConfigureAwait(false);
            foreach (var (kind, ids) in result.AppliedIds)
                _options.Hints.Discard(kind, ids, result.HintMark);

            var config = _config with
            {
                LastSuccessAt = _time.GetUtcNow(),
                LastRun = new SyncRunCounts(result.Emitted, result.Fetched, result.Applied, result.Merged, result.Pending,
                    result.Quarantined, result.Failed, result.BlobsUploaded, result.BlobsDownloaded, result.BlobsWanted),
            };
            _configStore.Save(config);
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

    private SyncEngine BuildEngine(LibrarySession session) => new(
        Account.Transport,
        session,
        _options.Adapters(),
        new SqliteSyncStateStore(Link.StatePath),
        _time,
        Guid.NewGuid().ToString("N"),
        _options.Engine,
        _options.Assets,
        _options.PendingAssets,
        _options.Hints);

    /// <summary>What a failed run means: a pause for the user, or an error to retry after a wait.</summary>
    private async Task<(SyncRunOutcome Outcome, TimeSpan? RetryAfter, SyncPauseDto? Pause, SyncErrorDto? Error)> ClassifyAsync(Exception ex)
    {
        switch (ex)
        {
            case SyncPausedException paused when paused.Reason == SyncPauseReason.LibraryChanged:
                return (SyncRunOutcome.Stopped, null, await LibraryPauseAsync(SyncWire.Pause(SyncPauseReason.LibraryChanged)).ConfigureAwait(false), null);
            case SyncPausedException paused:
                return (SyncRunOutcome.Stopped, null, new SyncPauseDto(SyncWire.Pause(paused.Reason), paused.Kind, paused.Count, paused.Total), null);
            case LibraryChangedException:
                return (SyncRunOutcome.Stopped, null, await LibraryPauseAsync(SyncWire.Pause(SyncPauseReason.LibraryChanged)).ConfigureAwait(false), null);
            case LibraryMissingException:
                return (SyncRunOutcome.Stopped, null, await LibraryPauseAsync(SyncWire.LibraryMissing).ConfigureAwait(false), null);
            case PassphraseNeededException:
                return (SyncRunOutcome.Stopped, null, new SyncPauseDto(SyncWire.PassphraseNeeded), null);
            case SyncIntegrityException:
                _logger.Warning(LogCategory, $"The cloud library could not be verified: {ex.Message}");
                return (SyncRunOutcome.Stopped, null, new SyncPauseDto(SyncWire.CloudDamaged), null);
            case SyncTransportException transport when SyncPausedException.From(transport) is { } paused:
                return (SyncRunOutcome.Stopped, null, new SyncPauseDto(SyncWire.Pause(paused.Reason)), null);
            case SyncTransportException transport:
                return (SyncRunOutcome.Failed, transport.RetryAfter, null, new SyncErrorDto(ErrorCode(transport)));
            case HttpRequestException:
                return (SyncRunOutcome.Failed, null, null, new SyncErrorDto("offline"));
            case OperationCanceledException:
                return (SyncRunOutcome.Failed, null, null, new SyncErrorDto("transient"));
            case IOException:
                _logger.Warning(LogCategory, $"A sync run hit a file error: {ex.Message}");
                return (SyncRunOutcome.Failed, null, null, new SyncErrorDto("transient"));
            default:
                _logger.Error(LogCategory, "A sync run failed.", ex);
                return (SyncRunOutcome.Failed, null, null, new SyncErrorDto("internal"));
        }
    }

    private static string ErrorCode(SyncTransportException ex)
    {
        if (ex.Failure == SyncTransportFailure.RateLimited)
            return "rateLimited";
        for (Exception? inner = ex.InnerException; inner is not null; inner = inner.InnerException)
        {
            if (inner is HttpRequestException)
                return "offline";
        }
        return "transient";
    }

    /// <summary>A pause for a library this device was not linked to, carrying how many items adding them would bring.</summary>
    private async Task<SyncPauseDto> LibraryPauseAsync(string reason)
    {
        try
        {
            var counts = await SyncLibraryLink.CountLocalAsync(_options.Adapters(), _stopping.Token).ConfigureAwait(false);
            return new SyncPauseDto(reason, LocalItems: counts);
        }
        catch (OperationCanceledException)
        {
            return new SyncPauseDto(reason);
        }
        catch (Exception ex)
        {
            _logger.Error(LogCategory, "Could not count this device's items.", ex);
            return new SyncPauseDto(reason);
        }
    }
}
