using Mnemo.Infrastructure.Services.Sync.Engine;

namespace Mnemo.Host.Sync;

internal sealed partial class SyncRunLoop
{
    /// <summary>
    /// A manual sync wins over all others. Triggers that scan everything win over those that read only hints.
    /// </summary>
    internal static SyncTrigger Stronger(SyncTrigger? held, SyncTrigger incoming) =>
        held is { } current && Rank(current) >= Rank(incoming) ? current : incoming;

    private static int Rank(SyncTrigger trigger) => trigger switch
    {
        SyncTrigger.Manual => 7,
        SyncTrigger.Start => 6,
        SyncTrigger.Reconcile => 5,
        SyncTrigger.SlowTimer => 4,
        SyncTrigger.Network => 3,
        SyncTrigger.Changed => 2,
        SyncTrigger.Focus => 1,
        _ => 0,
    };

    private abstract class Command
    {
        public abstract Task RunAsync(CancellationToken cancellationToken);

        public abstract void Cancel();
    }

    private sealed class Command<T> : Command
    {
        private readonly Func<CancellationToken, Task<T>> _body;
        private readonly TaskCompletionSource<T> _result = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public Command(Func<CancellationToken, Task<T>> body)
        {
            _body = body;
        }

        public Task<T> Result => _result.Task;

        public override async Task RunAsync(CancellationToken cancellationToken)
        {
            try
            {
                _result.TrySetResult(await _body(cancellationToken).ConfigureAwait(false));
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                _result.TrySetCanceled(cancellationToken);
            }
            catch (Exception ex)
            {
                _result.TrySetException(ex);
            }
        }

        public override void Cancel() => _result.TrySetCanceled();
    }
}
