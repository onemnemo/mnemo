using System;
using System.Text.Json.Serialization;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Inbox;
using Mnemo.Host.Events;
using Mnemo.Infrastructure.Services.Updates;

namespace Mnemo.Host.Updates;

/// <summary>Where the update pipeline currently is. One value, so the SPA renders from a single field.</summary>
/// <remarks>
/// Serialized by name. The SPA branches on these strings, and the ordinals are not part of
/// any contract, so a value inserted in the middle of this list must not silently move
/// another one. The converter is declared here rather than on the whole host so no other
/// endpoint's shape changes with it.
/// </remarks>
[JsonConverter(typeof(JsonStringEnumConverter<UpdateStage>))]
public enum UpdateStage
{
    /// <summary>Nothing has been checked this session.</summary>
    Idle,
    Checking,
    /// <summary>A check completed and the selected channel had nothing newer.</summary>
    UpToDate,
    /// <summary>A newer build exists and has not been downloaded.</summary>
    Available,
    Downloading,
    /// <summary>Downloaded and staged; the next apply restarts into it.</summary>
    Ready,
    /// <summary>The last operation failed. <see cref="UpdateStatus.Error"/> says which.</summary>
    Failed,
}

/// <param name="Version">The running version.</param>
/// <param name="Channel">The normalized selected update channel.</param>
/// <param name="RunningChannel">The channel inferred from the running version, independent of the selected channel.</param>
/// <param name="SupportsInAppApply">False for portable and unpackaged builds.</param>
/// <param name="AwaitingChannelCatchUp">The selected channel has not reached the running version.</param>
/// <param name="ShouldPrompt">Whether the available update warrants a prompt, accounting for snoozed and skipped offers.</param>
/// <param name="Skipped">Whether the available version is skipped.</param>
/// <param name="Error">A translated error code, or null unless the stage is Failed.</param>
public sealed record UpdateStatus(
    UpdateStage Stage,
    string Version,
    string Channel,
    string RunningChannel,
    bool SupportsInAppApply,
    bool AwaitingChannelCatchUp,
    DateTime? LastCheckedUtc,
    string? AvailableVersion,
    string? ReleaseNotesMarkdown,
    int DownloadProgress,
    bool ShouldPrompt,
    bool Skipped,
    string? Error);

/// <summary>
/// The check / download / apply state machine, and the only thing that talks to
/// <see cref="IUpdateService"/>.
/// </summary>
/// <remarks>
/// <para>
/// A singleton rather than per-request work because the interesting state is not in the
/// database: the Velopack update object resolved by a check is what a later download and
/// apply operate on, and it lives in the service instance. An endpoint that re-checked on
/// every call would also re-download.
/// </para>
/// <para>
/// Every transition is pushed over the event stream as a whole status rather than a delta.
/// The SPA then has one shape to render and no ordering to reconstruct, which matters
/// because download progress arrives faster than a React render.
/// </para>
/// </remarks>
/// <summary>
/// <see cref="AutomaticChecks"/> is off for a dev run. Its version comes from the build props
/// and trails every release, so each launch would otherwise offer an update. A manual check
/// still runs.
/// </summary>
public sealed record UpdateCheckOptions(bool AutomaticChecks);

public sealed class UpdateCoordinator
{
    /// <summary>How long an automatic check waits after the last one. Matches the desktop's gate.</summary>
    public static readonly TimeSpan AutoCheckCooldown = TimeSpan.FromHours(6);

    /// <summary>How long "Later" holds the prompt off, if the app is not relaunched first.</summary>
    public static readonly TimeSpan SnoozeDuration = TimeSpan.FromHours(24);

    /// <summary>
    /// How many launches "Later" holds it off for. The snooze ends at whichever of this and
    /// <see cref="SnoozeDuration"/> arrives first: someone who has closed and reopened the
    /// app twice since dismissing is between tasks, which is a better moment to ask again
    /// than an arbitrary hour of the following day.
    /// </summary>
    public const int SnoozeLaunches = 2;

    private readonly IUpdateService _updates;
    private readonly ISettingsService _settings;
    private readonly IAppEventPublisher _events;
    private readonly ILoggerService _logger;

    // One operation at a time. Two concurrent checks would race over the service's
    // pending-update field, and a download started twice would write the same file twice.
    private readonly SemaphoreSlim _gate = new(1, 1);

    private UpdateStage _stage = UpdateStage.Idle;
    private AppUpdateInfo? _available;
    private int _progress;
    private string? _error;
    private string? _channel;
    private bool _shouldPrompt;
    private bool _skipped;

    // Tracks whether the service still holds the resolved download object. Restored offers have
    // metadata only.
    private bool _serviceHoldsOffer;

    // The launch bookkeeping runs once per process, not once per page load: the SPA calls
    // it on mount, and a reload during development would otherwise spend a snooze launch
    // and eat the post-update toast before anyone saw it.
    private int _launchHandled;

    private readonly UpdateCheckOptions _options;
    private readonly IInboxService? _inbox;
    private readonly object _inboxGate = new();
    private Task _inboxWrites = Task.CompletedTask;
    private string? _inboxOffered;
    private string? _inboxFailed;
    private bool _failedCheckWasAutomatic;

    public UpdateCoordinator(
        IUpdateService updates,
        ISettingsService settings,
        IAppEventPublisher events,
        ILoggerService logger,
        UpdateCheckOptions options,
        IInboxService? inbox = null)
    {
        _inbox = inbox;
        _updates = updates;
        _settings = settings;
        _events = events;
        _logger = logger;
        _options = options;
    }

    public async Task<UpdateStatus> GetStatusAsync(CancellationToken cancellationToken = default)
    {
        var channel = await ReadChannelAsync(cancellationToken).ConfigureAwait(false);
        return BuildStatus(channel, await ReadLastCheckedAsync().ConfigureAwait(false));
    }

    /// <summary>
    /// Reads the selected channel, forgetting anything the previous one found.
    /// </summary>
    /// <remarks>
    /// The channel is a plain setting, written through the same endpoint as every other
    /// dropdown, so nothing tells this class the track changed. Noticing it here means
    /// every entry point notices it, because all three start by asking for the channel.
    /// <para>
    /// An in-flight or already staged download survives the switch. Those bytes are on
    /// disk and the user asked for them; discarding a finished download because a
    /// dropdown moved would be a worse surprise than installing the build they were
    /// already waiting on.
    /// </para>
    /// </remarks>
    private async Task<string> ReadChannelAsync(CancellationToken cancellationToken)
    {
        var channel = await _updates.GetChannelAsync(cancellationToken).ConfigureAwait(false);
        if (_channel is null || string.Equals(_channel, channel, StringComparison.Ordinal))
        {
            _channel = channel;
            return channel;
        }

        _channel = channel;
        if (_stage is UpdateStage.Downloading or UpdateStage.Ready)
            return channel;

        _available = null;
        _serviceHoldsOffer = false;
        _progress = 0;
        _error = null;
        _shouldPrompt = false;
        _skipped = false;
        _stage = UpdateStage.Idle;
        return channel;
    }

    /// <summary>
    /// Decides whether the app may raise a toast about the pending update on its own.
    /// </summary>
    /// <remarks>
    /// Read at the end of a check rather than when the status is built, because the answer
    /// costs three settings reads and the status is built on every percent of a download.
    /// Nothing between two checks can turn a "no" back into a "yes": snoozing and skipping
    /// both write here and set the flags themselves.
    /// </remarks>
    private async Task RefreshPromptGateAsync()
    {
        if (_available is null)
        {
            _shouldPrompt = false;
            _skipped = false;
            return;
        }

        var skipped = await _settings.GetAsync<string?>(UpdateSettingsKeys.SkippedVersion).ConfigureAwait(false);
        _skipped = UpdateGatePolicy.IsSkipped(skipped, _available.Version);

        var remindAt = await _settings.GetAsync<DateTime?>(UpdateSettingsKeys.RemindAtUtc).ConfigureAwait(false);
        var launches = await _settings.GetAsync<int?>(UpdateSettingsKeys.SnoozeLaunchesRemaining).ConfigureAwait(false);
        _shouldPrompt = !_skipped && !UpdateGatePolicy.IsSnoozeActive(remindAt, launches);
    }

    /// <summary>
    /// Restores an offer a previous process found, for a process that has none of its own.
    /// </summary>
    /// <remarks>
    /// Only reached once an automatic check has just declined to run because the cooldown
    /// has not passed: the answer from the last real check is still the newest one there
    /// is, and it is on disk because <see cref="CheckAsync"/> writes it there the moment
    /// one is found. A process that already knows about an offer, including one that is
    /// mid-download, is left alone. Routed through <see cref="RefreshPromptGateAsync"/>
    /// rather than a separate check, so a resumed offer honours snooze and skip exactly as
    /// a freshly found one does.
    /// A declined offer stays on disk for the next real check to replace; see
    /// <see cref="UpdateGatePolicy.ShouldResumeOffer"/>.
    /// </remarks>
    private async Task ResumePendingOfferAsync(string channel)
    {
        if (_available is not null)
            return;

        var json = await _settings.GetAsync<string?>(UpdateSettingsKeys.PendingOfferJson).ConfigureAwait(false);
        if (string.IsNullOrEmpty(json))
            return;

        // A corrupt write is treated as no offer at all rather than something worth failing over.
        var stored = AppUpdateInfoPersistence.Read(json);
        if (stored is null)
            return;

        if (!UpdateGatePolicy.ShouldResumeOffer(
                stored.Offer.Version, stored.Channel, _updates.CurrentDisplayVersion, channel))
            return;

        _available = stored.Offer;
        // A persisted offer does not retain its resolved download object.
        _serviceHoldsOffer = false;
        _error = null;
        _stage = UpdateStage.Available;
        await RefreshPromptGateAsync().ConfigureAwait(false);
    }

    /// <summary>
    /// Once per process: spends a launch of any active snooze, and hands back the version
    /// this launch was updated into, if it was.
    /// </summary>
    /// <remarks>
    /// Both halves belong to the launch rather than to a check, which is why they are one
    /// call. The post-update version is cleared as it is read: it exists to be said once,
    /// and a marker left on disk would say it again at every launch after.
    /// </remarks>
    public async Task<string?> BeginLaunchAsync(CancellationToken cancellationToken = default)
    {
        if (Interlocked.Exchange(ref _launchHandled, 1) == 1)
            return null;

        ClearStaleUpdateRows();

        var launches = await _settings.GetAsync<int?>(UpdateSettingsKeys.SnoozeLaunchesRemaining).ConfigureAwait(false);
        if (launches is > 0)
            await _settings.SetAsync(UpdateSettingsKeys.SnoozeLaunchesRemaining, launches.Value - 1).ConfigureAwait(false);

        var updatedTo = await _settings.GetAsync<string?>(UpdateSettingsKeys.PendingPostUpdateToastVersion).ConfigureAwait(false);
        if (!string.IsNullOrEmpty(updatedTo))
            await _settings.SetAsync<string?>(UpdateSettingsKeys.PendingPostUpdateToastVersion, null).ConfigureAwait(false);

        cancellationToken.ThrowIfCancellationRequested();
        return string.IsNullOrEmpty(updatedTo) ? null : updatedTo;
    }

    /// <summary>Holds the prompt off for a day or two launches, whichever comes first.</summary>
    public async Task<UpdateStatus> SnoozeAsync(CancellationToken cancellationToken = default)
    {
        var channel = await ReadChannelAsync(cancellationToken).ConfigureAwait(false);

        await _settings.SetAsync(UpdateSettingsKeys.RemindAtUtc, DateTime.UtcNow + SnoozeDuration).ConfigureAwait(false);
        await _settings.SetAsync(UpdateSettingsKeys.SnoozeLaunchesRemaining, SnoozeLaunches).ConfigureAwait(false);
        _shouldPrompt = false;

        return BuildStatus(channel, await ReadLastCheckedAsync().ConfigureAwait(false));
    }

    /// <summary>
    /// Stops the app raising the pending version again on its own.
    /// </summary>
    /// <remarks>
    /// Only the prompt is skipped. The updater keeps offering the same version in Settings,
    /// because "stop telling me about this" and "never install this" are different requests
    /// and only the first one was made.
    /// </remarks>
    public async Task<UpdateStatus> SkipAvailableVersionAsync(CancellationToken cancellationToken = default)
    {
        var channel = await ReadChannelAsync(cancellationToken).ConfigureAwait(false);

        if (_available is not null)
        {
            await _settings.SetAsync(UpdateSettingsKeys.SkippedVersion, _available.Version).ConfigureAwait(false);
            await _settings.SetAsync<string?>(UpdateSettingsKeys.PendingOfferJson, null).ConfigureAwait(false);
            _skipped = true;
            _shouldPrompt = false;
        }

        return BuildStatus(channel, await ReadLastCheckedAsync().ConfigureAwait(false));
    }

    /// <summary>
    /// Runs a check, or declines to when <paramref name="automatic"/> and the user has
    /// either turned automatic checks off or had one recently. A dev run declines every
    /// automatic check (see <see cref="UpdateCheckOptions"/>).
    /// </summary>
    /// <remarks>
    /// The gate lives here rather than in the caller so both the startup check and any
    /// future caller obey it. A declined automatic check is not an error: it answers with
    /// the status as it stands.
    /// </remarks>
    public async Task<UpdateStatus> CheckAsync(bool automatic, CancellationToken cancellationToken = default)
    {
        var channel = await ReadChannelAsync(cancellationToken).ConfigureAwait(false);
        var lastChecked = await ReadLastCheckedAsync().ConfigureAwait(false);

        if (automatic)
        {
            if (!_options.AutomaticChecks)
                return BuildStatus(channel, lastChecked);

            if (!await _settings.GetAsync(UpdateSettingsKeys.AutoCheck, true).ConfigureAwait(false))
                return BuildStatus(channel, lastChecked);

            if (lastChecked.HasValue && DateTime.UtcNow - lastChecked.Value < AutoCheckCooldown)
            {
                await ResumePendingOfferAsync(channel).ConfigureAwait(false);
                return BuildStatus(channel, lastChecked);
            }
        }

        // A download already in flight or staged is the more advanced state; re-checking
        // would discard the very update the user is waiting on.
        if (_stage is UpdateStage.Downloading or UpdateStage.Ready)
            return BuildStatus(channel, lastChecked);

        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            SetStage(UpdateStage.Checking, channel, lastChecked);

            var result = await _updates.CheckForUpdatesAsync(cancellationToken).ConfigureAwait(false);

            lastChecked = DateTime.UtcNow;
            await _settings.SetAsync(UpdateSettingsKeys.LastCheckedUtc, lastChecked).ConfigureAwait(false);

            if (!result.IsSuccess)
            {
                _logger.Warning("Updates", $"Update check failed: {result.ErrorMessage}");
                _available = null;
                _serviceHoldsOffer = false;
                _error = "check_failed";
                _failedCheckWasAutomatic = automatic;
                await RefreshPromptGateAsync().ConfigureAwait(false);
                SetStage(UpdateStage.Failed, channel, lastChecked);
                return BuildStatus(channel, lastChecked);
            }

            _error = null;
            _available = result.Value;
            _serviceHoldsOffer = _available is not null;
            await _settings.SetAsync<string?>(
                UpdateSettingsKeys.PendingOfferJson,
                _available is null ? null : AppUpdateInfoPersistence.Serialize(_available, channel)).ConfigureAwait(false);
            await RefreshPromptGateAsync().ConfigureAwait(false);
            SetStage(_available is null ? UpdateStage.UpToDate : UpdateStage.Available, channel, lastChecked);
            return BuildStatus(channel, lastChecked);
        }
        finally
        {
            _gate.Release();
        }
    }

    /// <summary>
    /// Starts downloading the pending update and returns immediately.
    /// </summary>
    /// <remarks>
    /// Not awaited by the request: a self-contained build is a few hundred megabytes, and
    /// a response held open for that long is a request the SPA has to nurse through a
    /// timeout. Progress and the final stage arrive over the event stream instead.
    /// </remarks>
    public async Task<UpdateStatus> BeginDownloadAsync(CancellationToken cancellationToken = default)
    {
        var channel = await ReadChannelAsync(cancellationToken).ConfigureAwait(false);
        var lastChecked = await ReadLastCheckedAsync().ConfigureAwait(false);

        if (_stage is UpdateStage.Downloading or UpdateStage.Ready || _available is null)
            return BuildStatus(channel, lastChecked);

        // Resolve restored offers before downloading. A manual check bypasses the automatic
        // cooldown.
        if (!_serviceHoldsOffer)
        {
            await CheckAsync(automatic: false, cancellationToken).ConfigureAwait(false);
            channel = await ReadChannelAsync(cancellationToken).ConfigureAwait(false);
            lastChecked = await ReadLastCheckedAsync().ConfigureAwait(false);
            if (_available is null || !_serviceHoldsOffer)
                return BuildStatus(channel, lastChecked);
        }

        var update = _available;
        _progress = 0;
        _error = null;
        SetStage(UpdateStage.Downloading, channel, lastChecked);

        // Detached from the request on purpose, so its cancellation token cannot abort a
        // download because the caller navigated away.
        _ = Task.Run(() => RunDownloadAsync(update, channel), CancellationToken.None);
        return BuildStatus(channel, lastChecked);
    }

    private async Task RunDownloadAsync(AppUpdateInfo update, string channel)
    {
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            var lastChecked = await ReadLastCheckedAsync().ConfigureAwait(false);

            // Reported only when the whole number changes: Velopack raises this per chunk,
            // and an event per chunk would be thousands of SSE frames for one download.
            var progress = new Progress<int>(percent =>
            {
                var clamped = Math.Clamp(percent, 0, 100);
                if (clamped == _progress)
                    return;

                _progress = clamped;
                Publish(BuildStatus(channel, lastChecked));
            });

            var result = await _updates.DownloadUpdatesAsync(update, progress).ConfigureAwait(false);
            if (!result.IsSuccess)
            {
                _logger.Warning("Updates", $"Update download failed: {result.ErrorMessage}");
                _error = "download_failed";
                SetStage(UpdateStage.Failed, channel, lastChecked);
                return;
            }

            _progress = 100;
            SetStage(UpdateStage.Ready, channel, lastChecked);
        }
        catch (Exception ex)
        {
            _logger.Error("Updates", "Update download threw.", ex);
            _error = "download_failed";
            SetStage(UpdateStage.Failed, channel, await ReadLastCheckedAsync().ConfigureAwait(false));
        }
        finally
        {
            _gate.Release();
        }
    }

    /// <summary>True when there is a staged update to restart into.</summary>
    public bool CanApply => _stage == UpdateStage.Ready;

    /// <summary>
    /// Applies the staged update. Persist the version before restart, then restore the previous
    /// settings if apply fails.
    /// </summary>
    public async Task ApplyAsync()
    {
        var offer = _available;
        string? storedOffer = null;
        var markerWritten = false;
        var offerCleared = false;

        try
        {
            if (offer is not null)
            {
                storedOffer = await _settings.GetAsync<string?>(UpdateSettingsKeys.PendingOfferJson).ConfigureAwait(false);
                await _settings.SetAsync(UpdateSettingsKeys.PendingPostUpdateToastVersion, offer.Version).ConfigureAwait(false);
                markerWritten = true;
                await _settings.SetAsync<string?>(UpdateSettingsKeys.PendingOfferJson, null).ConfigureAwait(false);
                offerCleared = true;
            }

            var result = _updates.ApplyUpdatesAndRestart();
            if (result.IsSuccess)
                return;

            _logger.Error("Updates", $"Update apply failed: {result.ErrorMessage}", result.Exception);
        }
        catch (Exception ex)
        {
            _logger.Error("Updates", "Update apply threw.", ex);
        }

        await RollBackApplyAsync(markerWritten, offerCleared, storedOffer).ConfigureAwait(false);

        // The channel read clears the error on a channel change, so the code the row shows
        // is set after it rather than before.
        var channel = await ReadChannelAsync(CancellationToken.None).ConfigureAwait(false);
        _error = "apply_failed";
        SetStage(UpdateStage.Failed, channel, await ReadLastCheckedAsync().ConfigureAwait(false));
    }

    /// <summary>
    /// Restores both pre-apply settings independently. Use the persisted offer to avoid
    /// resurrecting a skipped update; log storage failures without interrupting the second write.
    /// </summary>
    private async Task RollBackApplyAsync(bool markerWritten, bool offerCleared, string? storedOffer)
    {
        if (markerWritten)
        {
            try
            {
                await _settings.SetAsync<string?>(UpdateSettingsKeys.PendingPostUpdateToastVersion, null).ConfigureAwait(false);
            }
            catch (Exception ex)
            {
                _logger.Error("Updates", "Could not clear the marker written ahead of a failed update apply.", ex);
            }
        }

        if (!offerCleared)
            return;

        try
        {
            await _settings.SetAsync(UpdateSettingsKeys.PendingOfferJson, storedOffer).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            _logger.Error("Updates", "Could not restore the offer cleared ahead of a failed update apply.", ex);
        }
    }

    private void SetStage(UpdateStage stage, string channel, DateTime? lastChecked)
    {
        var previous = _stage;
        _stage = stage;
        Publish(BuildStatus(channel, lastChecked));

        RecordInbox(previous, stage);
    }

    /// <summary>
    /// The inbox keeps an offered or waiting update after its toast is gone, and lets go of it when
    /// it is not there any more. The writes run in order behind each other and off the caller, so a
    /// stage change never holds on the database and a Ready followed by a clear cannot land the
    /// wrong way round. Only a change of state writes.
    /// </summary>
    private void RecordInbox(UpdateStage previous, UpdateStage stage)
    {
        if (_inbox is null)
            return;

        var steps = new List<Func<Task>>();
        var version = _available?.Version ?? _updates.CurrentDisplayVersion;

        switch (stage)
        {
            case UpdateStage.Failed when _inboxFailed != _error && !(_error == "check_failed" && _failedCheckWasAutomatic):
                _inboxFailed = _error;
                var code = _error;
                steps.Add(() => InboxSources.UpdateFailedAsync(_inbox, _logger, code));
                break;
            case UpdateStage.Ready:
                _inboxOffered = null;
                steps.Add(() => InboxSources.UpdateResolvedAsync(_inbox, _logger, InboxKinds.UpdateAvailable));
                steps.Add(() => InboxSources.UpdateOfferedAsync(_inbox, _logger, InboxKinds.UpdateReady, version, InboxKinds.RestartAction));
                break;
            case UpdateStage.Available when _inboxOffered != version:
                _inboxOffered = version;
                steps.Add(() => InboxSources.UpdateOfferedAsync(_inbox, _logger, InboxKinds.UpdateAvailable, version, InboxKinds.OpenUpdatesAction));
                break;
            case UpdateStage.UpToDate when _inboxOffered is not null:
                _inboxOffered = null;
                steps.Add(() => InboxSources.UpdateResolvedAsync(_inbox, _logger, InboxKinds.UpdateAvailable));
                break;
        }

        if ((stage is UpdateStage.Ready or UpdateStage.Available or UpdateStage.UpToDate) && _inboxFailed is not null and not "apply_failed")
        {
            _inboxFailed = null;
            steps.Add(() => InboxSources.UpdateResolvedAsync(_inbox, _logger, InboxKinds.UpdateFailed));
        }

        if (previous == UpdateStage.Ready && stage != UpdateStage.Ready)
            steps.Add(() => InboxSources.UpdateResolvedAsync(_inbox, _logger, InboxKinds.UpdateReady));

        Enqueue(steps);
    }

    /// <summary>Neither update state outlives the process, so a row left by an earlier run is stale. An apply failure nobody has read stays.</summary>
    private void ClearStaleUpdateRows()
    {
        if (_inbox is null)
            return;

        Enqueue(
        [
            () => InboxSources.UpdateResolvedAsync(_inbox, _logger, InboxKinds.UpdateReady),
            () => InboxSources.UpdateResolvedAsync(_inbox, _logger, InboxKinds.UpdateAvailable),
            () => InboxSources.UpdateFailedStaleAsync(_inbox, _logger),
        ]);
    }

    private void Enqueue(List<Func<Task>> steps)
    {
        if (steps.Count == 0)
            return;

        lock (_inboxGate)
            _inboxWrites = WriteInboxAsync(_inboxWrites, steps);
    }

    private async Task WriteInboxAsync(Task previous, List<Func<Task>> steps)
    {
        try
        {
            await previous.ConfigureAwait(false);
            foreach (var step in steps)
                await step().ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            _logger.Warning("Updates", $"Could not update the inbox: {ex.Message}");
        }
    }

    private void Publish(UpdateStatus status) => _events.Publish(new AppEvent("update-status", status));

    private UpdateStatus BuildStatus(string channel, DateTime? lastChecked)
    {
        var version = _updates.CurrentDisplayVersion;
        var parsed = VelopackUpdateService.ParseVersion(version);
        return new UpdateStatus(
            _stage,
            version,
            channel,
            parsed is null ? UpdateChannels.Stable : UpdateChannels.ForVersion(parsed),
            _updates.SupportsInAppApply,
            UpdateChannels.IsAwaitingCatchUp(channel, parsed, _stage == UpdateStage.UpToDate),
            lastChecked,
            _available?.Version,
            _available?.ReleaseNotesMarkdown,
            _progress,
            _shouldPrompt,
            _skipped,
            _error);
    }

    private Task<DateTime?> ReadLastCheckedAsync() =>
        _settings.GetAsync<DateTime?>(UpdateSettingsKeys.LastCheckedUtc);
}
