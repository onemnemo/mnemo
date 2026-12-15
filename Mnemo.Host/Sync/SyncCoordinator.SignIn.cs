using Mnemo.Infrastructure.Services.Sync.Engine;
using Mnemo.Infrastructure.Services.Sync.Setup;
using Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;

namespace Mnemo.Host.Sync;

public sealed partial class SyncCoordinator
{
    /// <summary>
    /// Opens the Google sign-in in the browser and returns at once. The sign-in has its own time limit and does not
    /// block the worker. Only its result goes through the command channel.
    /// </summary>
    public SyncStatusDto Connect()
    {
        EnsureReady();
        var cancel = new CancellationTokenSource();
        var status = Update(() =>
        {
            if (_signingIn)
                throw SyncRefusedException.Conflict("sign_in_in_progress", "A sign-in is already open in the browser.");
            // A new sign-in replaces the kept token. That must not happen during a run.
            if (_connected && _config.Enabled)
                throw SyncRefusedException.Conflict("already_connected", "Google Drive is already connected.");
            _signingIn = true;
            _signInError = null;
            _signIn = cancel;
        });
        var pages = _options.SignInPages();
        _ = Task.Run(() => SignInAsync(cancel, pages));
        return status;
    }

    public SyncStatusDto CancelSignIn()
    {
        CancellationTokenSource? cancel;
        lock (_gate)
            cancel = _signIn;
        cancel?.Cancel();
        return Update(() =>
        {
            if (_signIn != cancel)
                return;
            _signingIn = false;
            _signIn = null;
        });
    }

    /// <summary>
    /// Forgets the Google sign-in. The state and the key ring stay. Signing in to the same account continues where it
    /// left off.
    /// </summary>
    public Task<SyncStatusDto> DisconnectAsync() => CommandAsync(async ct =>
    {
        await Account.SignOutAsync(ct).ConfigureAwait(false);
        return Update(() =>
        {
            _connected = false;
            _cloud = SyncCloud.Unknown;
            _signInError = null;
            if (_config.Enabled)
                _pause = new SyncPauseDto(SyncWire.Pause(SyncPauseReason.SignedOut));
        });
    });

    private async Task SignInAsync(CancellationTokenSource cancel, GoogleSignInPages pages)
    {
        try
        {
            await Account.SignInAsync(_options.OpenBrowser, pages, cancel.Token).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (cancel.IsCancellationRequested)
        {
            EndSignIn(cancel, null);
            return;
        }
        catch (Exception ex)
        {
            var failure = GoogleDesktopSignIn.FailureOf(ex);
            _logger.Info(LogCategory, $"Google sign-in did not finish: {failure}.");
            EndSignIn(cancel, failure switch
            {
                GoogleSignInFailure.Declined => "declined",
                GoogleSignInFailure.TimedOut => "timedOut",
                GoogleSignInFailure.ScopeMissing => "scopeMissing",
                _ => "failed",
            });
            return;
        }

        try
        {
            await _loop.PostAsync(async ct =>
            {
                await Account.ResetAsync().ConfigureAwait(false);
                var cloud = await TryProbeAsync(ct).ConfigureAwait(false);
                var resume = false;
                var status = Update(() =>
                {
                    if (_signIn == cancel)
                    {
                        _signingIn = false;
                        _signIn = null;
                    }
                    _connected = true;
                    _signInError = null;
                    _cloud = cloud;
                    if (_pause?.Reason == SyncWire.Pause(SyncPauseReason.SignedOut))
                    {
                        _pause = null;
                        resume = true;
                    }
                });
                if (resume)
                    _loop.Trigger(SyncTrigger.Start);
                return status;
            }).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is InvalidOperationException or OperationCanceledException)
        {
            _logger.Info(LogCategory, "The sign-in finished while sync was stopping.");
        }
    }

    private void EndSignIn(CancellationTokenSource cancel, string? error) => Update(() =>
    {
        if (_signIn != cancel)
            return;
        _signingIn = false;
        _signIn = null;
        _signInError = error;
    });
}
