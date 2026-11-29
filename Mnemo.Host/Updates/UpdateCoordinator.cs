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

// The SPA branches on these names, so they serialize by name.
[JsonConverter(typeof(JsonStringEnumConverter<UpdateStage>))]
public enum UpdateStage
{
    Idle,
    Checking,
    /// <summary>A check completed and the selected channel had nothing newer.</summary>
    UpToDate,
    Available,
    Downloading,
    /// <summary>Downloaded and staged. The next apply restarts into it.</summary>
    Ready,
    Failed,
}

/// <param name="SupportsInAppApply">False for portable and unpackaged builds.</param>
/// <param name="ShouldPrompt">Clear for a snoozed or skipped offer.</param>
/// <param name="Error">A translated error code. Null unless the stage is Failed.</param>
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

/// <summary>Automatic checks are off in a dev run since the build props version trails every release.</summary>
public sealed record UpdateCheckOptions(bool AutomaticChecks);

/// <summary>A singleton because the update object from a check is what a later download and apply use.</summary>
public sealed class UpdateCoordinator
{
    /// <summary>Matches the desktop's gate.</summary>
    public static readonly TimeSpan AutoCheckCooldown = TimeSpan.FromHours(6);

    public static readonly TimeSpan SnoozeDuration = TimeSpan.FromHours(24);

    /// <summary>The snooze ends at the first of this many launches or SnoozeDuration.</summary>
    public const int SnoozeLaunches = 2;

    private readonly IUpdateService _updates;
    private readonly ISettingsService _settings;
    private readonly IAppEventPublisher _events;
    private readonly ILoggerService _logger;

    // One operation at a time because concurrent checks would race over the pending update.
    private readonly SemaphoreSlim _gate = new(1, 1);

    private UpdateStage _stage = UpdateStage.Idle;
    private AppUpdateInfo? _available;
    private int _progress;
    private string? _error;
    private string? _channel;
    private bool _shouldPrompt;
    private bool _skipped;

    // Restored offers hold metadata only. The service may not hold the download.
    private bool _serviceHoldsOffer;

    // Runs once per process because a dev reload would otherwise spend a snooze launch and eat the toast.
    private int _launchHandled;

    private readonly UpdateCheckOptions _options;
    private readonly UpdateInboxRecorder? _inboxRecorder;
    private bool _failedCheckWasAutomatic;

    public UpdateCoordinator(
        IUpdateService updates,
        ISettingsService settings,
        IAppEventPublisher events,
        ILoggerService logger,
        UpdateCheckOptions options,
        IInboxService? inbox = null)
    {
        _inboxRecorder = inbox is null ? null : new UpdateInboxRecorder(inbox, logger);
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

    // Every entry point reads the channel first because the setting does not notify this class.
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

    /// <summary>Nothing between checks turns a no into a yes because snoozing and skipping set the flags.</summary>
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

    /// <summary>Snooze and skip still apply to a restored offer.</summary>
    private async Task ResumePendingOfferAsync(string channel)
    {
        if (_available is not null)
            return;

        var json = await _settings.GetAsync<string?>(UpdateSettingsKeys.PendingOfferJson).ConfigureAwait(false);
        if (string.IsNullOrEmpty(json))
            return;

        // A corrupt write counts as no offer.
        var stored = AppUpdateInfoPersistence.Read(json);
        if (stored is null)
            return;

        if (!UpdateGatePolicy.ShouldResumeOffer(
                stored.Offer.Version, stored.Channel, _updates.CurrentDisplayVersion, channel))
            return;

        _available = stored.Offer;
        _serviceHoldsOffer = false;
        _error = null;
        _stage = UpdateStage.Available;
        await RefreshPromptGateAsync().ConfigureAwait(false);
    }

    /// <summary>The post-update version is cleared as it is read so it shows once.</summary>
    public async Task<string?> BeginLaunchAsync(CancellationToken cancellationToken = default)
    {
        if (Interlocked.Exchange(ref _launchHandled, 1) == 1)
            return null;

        _inboxRecorder?.ClearStaleRows();

        var launches = await _settings.GetAsync<int?>(UpdateSettingsKeys.SnoozeLaunchesRemaining).ConfigureAwait(false);
        if (launches is > 0)
            await _settings.SetAsync(UpdateSettingsKeys.SnoozeLaunchesRemaining, launches.Value - 1).ConfigureAwait(false);

        var updatedTo = await _settings.GetAsync<string?>(UpdateSettingsKeys.PendingPostUpdateToastVersion).ConfigureAwait(false);
        if (!string.IsNullOrEmpty(updatedTo))
            await _settings.SetAsync<string?>(UpdateSettingsKeys.PendingPostUpdateToastVersion, null).ConfigureAwait(false);

        cancellationToken.ThrowIfCancellationRequested();
        return string.IsNullOrEmpty(updatedTo) ? null : updatedTo;
    }

    public async Task<UpdateStatus> SnoozeAsync(CancellationToken cancellationToken = default)
    {
        var channel = await ReadChannelAsync(cancellationToken).ConfigureAwait(false);

        await _settings.SetAsync(UpdateSettingsKeys.RemindAtUtc, DateTime.UtcNow + SnoozeDuration).ConfigureAwait(false);
        await _settings.SetAsync(UpdateSettingsKeys.SnoozeLaunchesRemaining, SnoozeLaunches).ConfigureAwait(false);
        _shouldPrompt = false;

        return BuildStatus(channel, await ReadLastCheckedAsync().ConfigureAwait(false));
    }

    /// <summary>Only the prompt is skipped because the updater still offers the version in Settings.</summary>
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

    /// <summary>A declined check is not an error and returns the current status.</summary>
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

        // Re-checking would discard the staged or in-flight update the user is waiting on.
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
                _error = UpdateErrorCodes.CheckFailed;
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

    /// <summary>The request does not await the download because a response held that long would time out.</summary>
    public async Task<UpdateStatus> BeginDownloadAsync(CancellationToken cancellationToken = default)
    {
        var channel = await ReadChannelAsync(cancellationToken).ConfigureAwait(false);
        var lastChecked = await ReadLastCheckedAsync().ConfigureAwait(false);

        if (_stage is UpdateStage.Downloading or UpdateStage.Ready || _available is null)
            return BuildStatus(channel, lastChecked);

        // A manual check bypasses the automatic cooldown.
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

        // Detached so the request token cannot abort the download when the caller navigates away.
        _ = Task.Run(() => RunDownloadAsync(update, channel), CancellationToken.None);
        return BuildStatus(channel, lastChecked);
    }

    private async Task RunDownloadAsync(AppUpdateInfo update, string channel)
    {
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            var lastChecked = await ReadLastCheckedAsync().ConfigureAwait(false);

            // Publish only when the whole number changes because Velopack reports per chunk.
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
                _error = UpdateErrorCodes.DownloadFailed;
                SetStage(UpdateStage.Failed, channel, lastChecked);
                return;
            }

            _progress = 100;
            SetStage(UpdateStage.Ready, channel, lastChecked);
        }
        catch (Exception ex)
        {
            _logger.Error("Updates", "Update download threw.", ex);
            _error = UpdateErrorCodes.DownloadFailed;
            SetStage(UpdateStage.Failed, channel, await ReadLastCheckedAsync().ConfigureAwait(false));
        }
        finally
        {
            _gate.Release();
        }
    }

    public bool CanApply => _stage == UpdateStage.Ready;

    /// <summary>The version is persisted before restart and settings are restored if apply fails.</summary>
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

        // The channel read clears the error. Set the error after that read.
        var channel = await ReadChannelAsync(CancellationToken.None).ConfigureAwait(false);
        _error = UpdateErrorCodes.ApplyFailed;
        SetStage(UpdateStage.Failed, channel, await ReadLastCheckedAsync().ConfigureAwait(false));
    }

    /// <summary>Uses the persisted offer so a skipped update is not revived. A storage failure does not stop the second write.</summary>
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

        _inboxRecorder?.OnStage(previous, stage, _error, _available?.Version ?? _updates.CurrentDisplayVersion, _failedCheckWasAutomatic);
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
