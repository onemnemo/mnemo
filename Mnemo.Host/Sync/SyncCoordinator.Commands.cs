using Mnemo.Sync;
using Mnemo.Sync.Crypto;
using Mnemo.Sync.Engine;
using Mnemo.Sync.Setup;
using Mnemo.Sync.State;

namespace Mnemo.Host.Sync;

public sealed partial class SyncCoordinator
{
    public Task<SyncStatusDto> ProbeAsync() => CommandAsync(async ct =>
    {
        RequireSignedIn();
        var cloud = await TryProbeAsync(ct).ConfigureAwait(false);
        return Update(() => _cloud = cloud);
    });

    /// <summary>Creates a library in an empty cloud or joins the one there. Joining never creates.</summary>
    public Task<SyncStatusDto> EnableAsync(string? mode, string? passphrase)
    {
        if (mode is not ("create" or "join"))
            throw SyncRefusedException.BadRequest("invalid_request", "The mode must be create or join.");
        if (mode == "create" && (passphrase is null || passphrase.Length < SyncLibraryLink.MinimumPassphraseLength))
            throw SyncRefusedException.BadRequest("weak_passphrase", $"The passphrase needs at least {SyncLibraryLink.MinimumPassphraseLength} characters.");
        if (string.IsNullOrEmpty(passphrase))
            throw SyncRefusedException.BadRequest("wrong_passphrase", "The passphrase does not unlock this library.");

        return CommandAsync(async ct =>
        {
            RequireSignedIn();
            if (await _options.DatabasesExist(ct).ConfigureAwait(false))
                throw SyncRefusedException.Conflict("databases_exist", "Sync is off while this library has databases.");
            if (mode == "create")
            {
                var created = await Guard(() => Link.CreateAsync(Account.Transport, passphrase, ct)).ConfigureAwait(false);
                await Link.AdoptAsync(created, ct).ConfigureAwait(false);
                return Linked();
            }

            var opened = await Guard(() => Link.OpenAsync(Account.Transport, passphrase, ct)).ConfigureAwait(false);
            return await JoinOrOfferAsync(opened, ct).ConfigureAwait(false);
        });
    }

    public Task<SyncStatusDto> ResolveAsync(string? action, string? passphrase, bool confirm) => action switch
    {
        "confirmDeletes" => CommandAsync(_ =>
        {
            RequirePause(SyncWire.BulkDelete);
            var status = Update(() =>
            {
                if (_pause is { Kind: { } kind, Count: { } count })
                    _confirmedDeletes = new Dictionary<string, int>(_confirmedDeletes) { [kind] = count };
                _pause = null;
            });
            _loop.Trigger(SyncTrigger.Manual);
            return Task.FromResult(status);
        }),
        "unlock" => CommandAsync(async ct =>
        {
            RequirePause(SyncWire.PassphraseNeeded);
            if (string.IsNullOrEmpty(passphrase))
                throw SyncRefusedException.BadRequest("wrong_passphrase", "The passphrase does not unlock this library.");
            var opened = await Guard(() => Link.OpenAsync(Account.Transport, passphrase, ct)).ConfigureAwait(false);
            return await JoinOrOfferAsync(opened, ct).ConfigureAwait(false);
        }),
        "addToLibrary" => CommandAsync(ct => AddToLibraryAsync(passphrase, ct)),
        "replaceCloudLibrary" => ReplaceCloudLibraryAsync(passphrase, confirm),
        "becomeNewDevice" => CommandAsync(_ =>
        {
            RequirePause(SyncWire.DeviceIdentityConflict);
            Link.ResetState();
            var status = Update(() => _pause = null);
            _loop.Trigger(SyncTrigger.Start);
            return Task.FromResult(status);
        }),
        "retryQuarantined" => CommandAsync(async ct =>
        {
            lock (_gate)
            {
                if (_quarantined == 0 || !_config.Enabled)
                    throw SyncRefusedException.Conflict("nothing_to_resolve", "No device is set aside.");
            }
            LibrarySession session;
            try
            {
                session = await Link.ResumeAsync(Account.Transport, ct).ConfigureAwait(false);
            }
            catch (Exception ex) when (ex is LibraryChangedException or LibraryMissingException or PassphraseNeededException)
            {
                // The library cannot be opened. Show that now instead of the quarantine.
                var (_, _, pause, _) = await ClassifyAsync(ex).ConfigureAwait(false);
                return Update(() => _pause = pause);
            }
            await BuildEngine(session).ClearQuarantineAsync(null, ct).ConfigureAwait(false);
            var status = Update(() => _quarantined = 0);
            _loop.Trigger(SyncTrigger.Manual);
            return status;
        }),
        _ => throw SyncRefusedException.BadRequest("invalid_request", "That is not something sync can resolve."),
    };

    public SyncStatusDto SyncNow()
    {
        EnsureReady();
        _loop.Trigger(SyncTrigger.Manual);
        return GetStatus();
    }

    public void Nudge(string? reason, string? window = null)
    {
        // Kept even while sync is not ready so the first run after setup polls at the right pace.
        if (reason == "visible" || reason == "hidden")
        {
            _loop.SetVisible(window ?? "", reason == "visible");
            return;
        }
        lock (_gate)
        {
            if (_availability != SyncWire.Ready)
                return;
        }
        if (reason == "focus")
            _loop.Trigger(SyncTrigger.Focus);
        else if (reason == "online")
            _loop.Trigger(SyncTrigger.Network);
    }

    /// <summary>Holds every automatic run while paused. Posting this as a command already stopped the run in progress.</summary>
    public Task<SyncStatusDto> SetPausedAsync(bool paused) => CommandAsync(_ =>
    {
        var config = _config with { UserPaused = paused };
        _configStore.Save(config);
        var status = Update(() => _config = config);
        if (!paused)
            _loop.Trigger(SyncTrigger.Manual);
        return Task.FromResult(status);
    });

    /// <summary>
    /// Turns sync off and keeps the state. Turning it on again with the same library still knows what was deleted
    /// here.
    /// </summary>
    public Task<SyncStatusDto> TurnOffAsync(bool signOut) => CommandAsync(async ct =>
    {
        await Link.ForgetRingAsync(ct).ConfigureAwait(false);
        if (signOut)
            await Account.SignOutAsync(ct).ConfigureAwait(false);
        var config = _config with { Enabled = false, UserPaused = false, TurnedOffReason = null };
        _configStore.Save(config);
        _loop.ResetBackoff();
        return Update(() =>
        {
            _config = config;
            _candidate = null;
            _pause = null;
            _error = null;
            _confirmedDeletes = NoDeletes;
            if (signOut)
            {
                _connected = false;
                _cloud = SyncCloud.Unknown;
            }
        });
    });

    private async Task<SyncStatusDto> AddToLibraryAsync(string? passphrase, CancellationToken ct)
    {
        RequirePause(SyncWire.LibraryChanged, SyncWire.LibraryMissing);
        LibrarySession? session;
        lock (_gate)
            session = _candidate;
        if (session is null)
        {
            try
            {
                session = await Link.ResumeAsync(Account.Transport, ct).ConfigureAwait(false);
            }
            catch (Exception ex) when (ex is LibraryChangedException or PassphraseNeededException or LibraryMissingException)
            {
                session = null;
            }
        }
        if (session is null && string.IsNullOrEmpty(passphrase))
            throw SyncRefusedException.BadRequest("passphrase_required", "The passphrase of that library is needed.");
        session ??= await Guard(() => Link.OpenAsync(Account.Transport, passphrase!, ct)).ConfigureAwait(false);

        Link.ResetState();
        await Link.AdoptAsync(session, ct).ConfigureAwait(false);
        return Linked();
    }

    /// <summary>Deletes the cloud copy and starts a new library from this device. Only the destructive confirm button sends <paramref name="confirm"/>.</summary>
    private Task<SyncStatusDto> ReplaceCloudLibraryAsync(string? passphrase, bool confirm)
    {
        if (!confirm)
            throw SyncRefusedException.BadRequest("confirm_required", "Replacing the cloud library needs a confirmation.");
        if (passphrase is null || passphrase.Length < SyncLibraryLink.MinimumPassphraseLength)
            throw SyncRefusedException.BadRequest("weak_passphrase", $"The passphrase needs at least {SyncLibraryLink.MinimumPassphraseLength} characters.");

        return CommandAsync(async ct =>
        {
            RequireSignedIn();
            lock (_gate)
            {
                var allowed = !_config.Enabled || _pause?.Reason is SyncWire.PassphraseNeeded or SyncWire.LibraryChanged or SyncWire.LibraryMissing;
                if (!allowed)
                    throw SyncRefusedException.Conflict("nothing_to_resolve", "The cloud library can only be replaced while it cannot be opened.");
            }
            Update(() => _replacing = true);
            try
            {
                await Link.ClearCloudAsync(Account.Transport, ct).ConfigureAwait(false);
                var created = await Guard(() => Link.CreateAsync(Account.Transport, passphrase, ct)).ConfigureAwait(false);
                Link.ResetState();
                await Link.AdoptAsync(created, ct).ConfigureAwait(false);
            }
            catch
            {
                Update(() => _replacing = false);
                throw;
            }
            return Linked();
        });
    }

    /// <summary>
    /// Keeps the opened library when the state is not pinned to another one. Otherwise holds it until the user
    /// chooses.
    /// </summary>
    private async Task<SyncStatusDto> JoinOrOfferAsync(LibrarySession session, CancellationToken ct)
    {
        if (!await Link.PinsOtherLibraryAsync(session, ct).ConfigureAwait(false))
        {
            await Link.AdoptAsync(session, ct).ConfigureAwait(false);
            return Linked();
        }

        var pause = await LibraryPauseAsync(SyncWire.LibraryChanged).ConfigureAwait(false);
        var config = _config with { Enabled = true, UserPaused = false, TurnedOffReason = null };
        _configStore.Save(config);
        return Update(() =>
        {
            _config = config;
            _candidate = session;
            _pause = pause;
            _error = null;
            _cloud = SyncCloud.HasLibrary;
        });
    }

    /// <summary>
    /// Marks sync as on and linked. The next run reads everything and the hints collected so far are dropped.
    /// </summary>
    private SyncStatusDto Linked()
    {
        var config = _config with { Enabled = true, UserPaused = false, TurnedOffReason = null };
        _configStore.Save(config);
        _options.Hints.Clear();
        _loop.ResetBackoff();
        var status = Update(() =>
        {
            _config = config;
            _candidate = null;
            _pause = null;
            _error = null;
            _replacing = false;
            _confirmedDeletes = NoDeletes;
            _cloud = SyncCloud.HasLibrary;
        });
        _loop.Trigger(SyncTrigger.Start);
        return status;
    }

    private Task<SyncStatusDto> CommandAsync(Func<CancellationToken, Task<SyncStatusDto>> body)
    {
        EnsureReady();
        return _loop.PostAsync(async ct =>
        {
            try
            {
                return await body(ct).ConfigureAwait(false);
            }
            catch (SyncTransportException ex) when (ex.Failure == SyncTransportFailure.Unauthorized)
            {
                throw SyncRefusedException.Conflict("not_signed_in", "Google Drive needs to be signed in again.");
            }
            catch (Exception ex) when (ex is SyncTransportException or HttpRequestException)
            {
                _logger.Warning(LogCategory, $"A sync command could not reach the cloud: {ex.Message}");
                throw new SyncRefusedException(503, "cloud_unavailable", "Google Drive could not be reached.");
            }
            catch (SyncIntegrityException ex)
            {
                _logger.Warning(LogCategory, $"A sync command found a damaged cloud library: {ex.Message}");
                throw SyncRefusedException.Conflict("cloud_damaged", "The cloud copy could not be verified.");
            }
        });
    }

    /// <summary>Turns the library outcomes a user can act on into refusals. The page words them.</summary>
    private static async Task<LibrarySession> Guard(Func<Task<LibrarySession>> open)
    {
        try
        {
            return await open().ConfigureAwait(false);
        }
        catch (WrongPassphraseException)
        {
            throw SyncRefusedException.BadRequest("wrong_passphrase", "The passphrase does not unlock this library.");
        }
        catch (LibraryExistsException)
        {
            throw SyncRefusedException.Conflict("library_exists", "The cloud already holds a library.");
        }
        catch (Exception ex) when (ex is NoLibraryException or LibraryMissingException)
        {
            throw SyncRefusedException.Conflict("no_library", "The cloud holds no library to join.");
        }
    }

    private void EnsureReady()
    {
        string availability;
        lock (_gate)
            availability = _availability;
        switch (availability)
        {
            case SyncWire.Unsupported:
                throw SyncRefusedException.Conflict("unsupported", "Sync is not available on this system.");
            case SyncWire.NotConfigured:
                throw SyncRefusedException.Conflict("not_configured", "Sync is not set up in this build.");
            case SyncWire.OtherInstance:
                throw SyncRefusedException.Conflict("other_instance", "Another copy of Mnemo is syncing this library.");
        }
    }

    private void RequireSignedIn()
    {
        lock (_gate)
        {
            if (!_connected)
                throw SyncRefusedException.Conflict("not_signed_in", "Google Drive is not signed in.");
        }
    }

    private void RequirePause(params string[] reasons)
    {
        lock (_gate)
        {
            if (_pause is null || !reasons.Contains(_pause.Reason))
                throw SyncRefusedException.Conflict("nothing_to_resolve", "Sync is not waiting for that.");
        }
    }

    private async Task<SyncCloud> TryProbeAsync(CancellationToken ct)
    {
        try
        {
            return await Link.ProbeAsync(Account.Transport, ct).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is SyncTransportException or HttpRequestException or IOException)
        {
            _logger.Warning(LogCategory, $"Could not look at the cloud: {ex.Message}");
            return SyncCloud.Unknown;
        }
    }

    private async Task ProbeInBackgroundAsync()
    {
        try
        {
            await ProbeAsync().ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is SyncRefusedException or InvalidOperationException or OperationCanceledException)
        {
            _logger.Info(LogCategory, $"The first look at the cloud did not run: {ex.Message}");
        }
    }
}
