using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Crypto;
using Mnemo.Infrastructure.Services.Sync.Engine;
using Mnemo.Infrastructure.Services.Sync.Setup;

namespace Mnemo.Host.Sync;

public sealed partial class SyncCoordinator
{
    /// <summary>Turns a failed run into a pause for the user or an error to retry after a wait.</summary>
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

    /// <summary>
    /// A pause for a library this device was not linked to, with the number of items that adding them would bring.
    /// </summary>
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
