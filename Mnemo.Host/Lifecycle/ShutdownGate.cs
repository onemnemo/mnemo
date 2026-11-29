namespace Mnemo.Host.Lifecycle;

public enum ShutdownVerdict
{
    Ready,
    Cancelled,
    TimedOut,
}

// Closing does not unmount React so autosaves need the window held open until the SPA answers.
// The gate is async because blocking the UI thread would stop the message loop the save needs.
public sealed class ShutdownGate
{
    // The SPA keys its handshake on this exact string.
    public const string EventName = "shutdown";

    private readonly Lock _sync = new();

    // Reset reassigns these, so every read must hold the lock.
    private TaskCompletionSource<bool> _verdict = NewVerdict();
    private TaskCompletionSource _holding = NewHolding();
    private bool _draining;

    private static TaskCompletionSource<bool> NewVerdict() => new(TaskCreationOptions.RunContinuationsAsynchronously);

    private static TaskCompletionSource NewHolding() => new(TaskCreationOptions.RunContinuationsAsynchronously);

    public bool TryBeginDrain()
    {
        lock (_sync)
        {
            if (_draining)
                return false;

            _draining = true;
            return true;
        }
    }

    public bool IsDraining
    {
        get
        {
            lock (_sync)
            {
                return _draining;
            }
        }
    }

    // Ignored once a verdict has been given.
    public void SignalHolding()
    {
        lock (_sync)
        {
            _holding.TrySetResult();
        }
    }

    public void SignalReady()
    {
        lock (_sync)
        {
            _verdict.TrySetResult(true);
        }
    }

    public void SignalCancelled()
    {
        lock (_sync)
        {
            _verdict.TrySetResult(false);
        }
    }

    // Required because otherwise the next close finds the drain claimed and closes with no save.
    public void Reset()
    {
        lock (_sync)
        {
            _draining = false;
            _verdict = NewVerdict();
            _holding = NewHolding();
        }
    }

    // Times out after grace unless SignalHolding stopped the clock.
    public async Task<ShutdownVerdict> WaitForVerdictAsync(TimeSpan grace, CancellationToken cancellationToken = default)
    {
        Task<bool> verdict;
        Task holding;
        lock (_sync)
        {
            verdict = _verdict.Task;
            holding = _holding.Task;
        }

        // Linked so the delay timer is disposed on the way out.
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        var expiry = Task.Delay(grace, deadline.Token);
        try
        {
            var first = await Task.WhenAny(verdict, holding, expiry).ConfigureAwait(false);
            if (first == expiry)
                return ShutdownVerdict.TimedOut;

            // A hold is not an answer. It only stops the timer.
            return await verdict.ConfigureAwait(false) ? ShutdownVerdict.Ready : ShutdownVerdict.Cancelled;
        }
        finally
        {
            deadline.Cancel();
        }
    }
}
