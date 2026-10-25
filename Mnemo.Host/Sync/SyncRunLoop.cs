using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Sync.Engine;

namespace Mnemo.Host.Sync;

internal enum SyncRunOutcome
{
    /// <summary>The run finished.</summary>
    Done,

    /// <summary>The run failed in a way worth retrying later.</summary>
    Failed,

    /// <summary>The run stopped on purpose, a pause the user has to look at.</summary>
    Stopped,

    /// <summary>A command or shutdown cancelled the run before it finished.</summary>
    Cancelled,
}

/// <summary>What the loop runs: whether a trigger may run now, the run itself, and what to do once the loop has settled after it.</summary>
internal interface ISyncRunHost
{
    bool Accepts(SyncTrigger trigger);

    Task<(SyncRunOutcome Outcome, TimeSpan? RetryAfter)> RunAsync(SyncTrigger trigger, CancellationToken cancellationToken);

    void RunSettled(DateTimeOffset? nextRetryAt);
}

/// <summary>
/// One worker for runs and for every command that changes sync. A command cancels the run in
/// progress, waits for it to end and then runs alone, in arrival order, because a command that
/// saved the state beside a run would drop that run's outbox. Triggers that arrive meanwhile
/// collapse into one, the strongest. Timers read the injected clock so tests can drive them.
/// </summary>
internal sealed class SyncRunLoop : IAsyncDisposable
{
    /// <summary>A focus or network nudge this soon after a run ends adds nothing.</summary>
    public static readonly TimeSpan QuickRunGap = TimeSpan.FromSeconds(60);

    /// <summary>Hints that keep coming hold a run back at most this long.</summary>
    public static readonly TimeSpan ChangeHoldLimit = TimeSpan.FromSeconds(30);

    private readonly ISyncRunHost _host;
    private readonly TimeProvider _time;
    private readonly ILoggerService _logger;
    private readonly SyncBackoff _backoff;
    private readonly object _lock = new();
    private readonly Queue<Command> _commands = new();
    private readonly SemaphoreSlim _signal = new(0);
    private readonly CancellationTokenSource _stop = new();
    private readonly List<ITimer> _timers = new();
    private ITimer? _changeTimer;
    private ITimer? _retryTimer;
    private Task? _worker;
    private CancellationTokenSource? _run;
    private SyncTrigger? _pending;
    private SyncTrigger? _deferred;
    private SyncTrigger? _failedTrigger;
    private DateTimeOffset? _changeFirst;
    private DateTimeOffset? _lastRunEnded;
    private DateTimeOffset? _nextRetryAt;
    private bool _stopped;
    private bool _working;

    public SyncRunLoop(ISyncRunHost host, TimeProvider time, ILoggerService logger, SyncBackoff? backoff = null)
    {
        _host = host;
        _time = time;
        _logger = logger;
        _backoff = backoff ?? new SyncBackoff();
    }

    public DateTimeOffset? NextRetryAt
    {
        get
        {
            lock (_lock)
                return _nextRetryAt;
        }
    }

    /// <summary>Nothing is running or waiting to run.</summary>
    public bool IsQuiet
    {
        get
        {
            lock (_lock)
                return !_working && _commands.Count == 0 && _pending is null;
        }
    }

    public void Start()
    {
        lock (_lock)
        {
            if (_worker is not null || _stopped)
                return;
            _timers.Add(_time.CreateTimer(_ => Trigger(SyncTrigger.RemoteTimer), null, SyncPlanner.RemoteInterval, SyncPlanner.RemoteInterval));
            _timers.Add(_time.CreateTimer(_ => Trigger(SyncTrigger.SlowTimer), null, SyncPlanner.FullInterval, SyncPlanner.FullInterval));
            _changeTimer = _time.CreateTimer(_ => ChangeDue(), null, Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
            _retryTimer = _time.CreateTimer(_ => RetryDue(), null, Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
            _worker = Task.Run(WorkAsync);
        }
    }

    /// <summary>Runs <paramref name="body"/> on the worker once the run in progress has ended.</summary>
    public Task<T> PostAsync<T>(Func<CancellationToken, Task<T>> body)
    {
        var command = new Command<T>(body);
        lock (_lock)
        {
            if (_stopped || _worker is null)
                return Task.FromException<T>(new InvalidOperationException("Sync is not running."));
            _commands.Enqueue(command);
            _run?.Cancel();
        }
        _signal.Release();
        return command.Result;
    }

    public void Trigger(SyncTrigger trigger)
    {
        lock (_lock)
        {
            if (_stopped)
                return;
            var now = _time.GetUtcNow();
            if (trigger is SyncTrigger.Focus or SyncTrigger.Network && _lastRunEnded is { } ended && now - ended < QuickRunGap)
                return;
            if (_nextRetryAt is { } retry && now < retry && trigger is not (SyncTrigger.Manual or SyncTrigger.Network))
            {
                _deferred = Stronger(_deferred, trigger);
                return;
            }
            _pending = Stronger(_pending, trigger);
        }
        _signal.Release();
    }

    /// <summary>Forgets the failures so far, for a sync that was just linked again or switched off.</summary>
    public void ResetBackoff()
    {
        lock (_lock)
        {
            if (_stopped)
                return;
            _backoff.Reset();
            _nextRetryAt = null;
            _failedTrigger = null;
            _retryTimer?.Change(Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
            if (_deferred is { } deferred)
                _pending = Stronger(_pending, deferred);
            _deferred = null;
        }
        _signal.Release();
    }

    /// <summary>A store wrote something. The run waits for the writes to settle, but never longer than <see cref="ChangeHoldLimit"/>.</summary>
    public void Changed()
    {
        lock (_lock)
        {
            if (_stopped || _changeTimer is null)
                return;
            var now = _time.GetUtcNow();
            _changeFirst ??= now;
            var left = ChangeHoldLimit - (now - _changeFirst.Value);
            var due = left < SyncPlanner.ChangeDelay ? left : SyncPlanner.ChangeDelay;
            _changeTimer.Change(due < TimeSpan.Zero ? TimeSpan.Zero : due, Timeout.InfiniteTimeSpan);
        }
    }

    /// <summary>Stops the worker and waits for it, so no run touches the state after this returns.</summary>
    public async Task StopAsync(CancellationToken cancellationToken)
    {
        Task? worker;
        bool already;
        lock (_lock)
        {
            already = _stopped;
            _stopped = true;
            _run?.Cancel();
            worker = _worker;
            foreach (var command in _commands)
                command.Cancel();
            _commands.Clear();
        }
        if (!already)
            _stop.Cancel();
        if (worker is not null)
            await worker.WaitAsync(cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Stops the worker unless a bounded stop already gave up on it; a worker still running keeps its signals.</summary>
    public async ValueTask DisposeAsync()
    {
        bool stopped;
        lock (_lock)
            stopped = _stopped;
        if (!stopped)
            await StopAsync(CancellationToken.None).ConfigureAwait(false);
        lock (_lock)
        {
            foreach (var timer in _timers)
                timer.Dispose();
            _timers.Clear();
            _changeTimer?.Dispose();
            _retryTimer?.Dispose();
        }
        if (_worker is null || _worker.IsCompleted)
        {
            _stop.Dispose();
            _signal.Dispose();
        }
    }

    /// <summary>Full-scan triggers win over the ones that read only hints, and a manual sync wins over all.</summary>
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

    private void ChangeDue()
    {
        lock (_lock)
            _changeFirst = null;
        Trigger(SyncTrigger.Changed);
    }

    private void RetryDue()
    {
        SyncTrigger? next;
        lock (_lock)
        {
            _nextRetryAt = null;
            next = _failedTrigger is { } failed ? Stronger(_deferred, failed) : _deferred;
            _failedTrigger = null;
            _deferred = null;
        }
        if (next is { } trigger)
            Trigger(trigger);
    }

    private async Task WorkAsync()
    {
        while (true)
        {
            try
            {
                await _signal.WaitAsync(_stop.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                return;
            }

            while (!_stop.IsCancellationRequested)
            {
                Command? command = null;
                SyncTrigger? trigger = null;
                lock (_lock)
                {
                    if (_commands.Count > 0)
                        command = _commands.Dequeue();
                    else if (_pending is { } pending)
                    {
                        trigger = pending;
                        _pending = null;
                    }
                    _working = command is not null || trigger is not null;
                }

                if (command is not null)
                    await command.RunAsync(_stop.Token).ConfigureAwait(false);
                else if (trigger is { } next)
                    await RunOneAsync(next).ConfigureAwait(false);
                else
                    break;
            }
        }
    }

    private async Task RunOneAsync(SyncTrigger trigger)
    {
        bool accepted;
        try
        {
            accepted = _host.Accepts(trigger);
        }
        catch (Exception ex)
        {
            _logger.Error("Sync", $"Could not decide whether a {trigger} sync may run.", ex);
            accepted = false;
        }
        if (!accepted)
            return;

        CancellationTokenSource run;
        lock (_lock)
        {
            run = CancellationTokenSource.CreateLinkedTokenSource(_stop.Token);
            _run = run;
            if (_commands.Count > 0)
                run.Cancel();
        }

        (SyncRunOutcome Outcome, TimeSpan? RetryAfter) result;
        try
        {
            result = await _host.RunAsync(trigger, run.Token).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            _logger.Error("Sync", $"A {trigger} sync run failed outside its own error handling.", ex);
            result = (SyncRunOutcome.Failed, null);
        }

        DateTimeOffset? nextRetry;
        lock (_lock)
        {
            _run = null;
            run.Dispose();
            _lastRunEnded = _time.GetUtcNow();
            switch (result.Outcome)
            {
                case SyncRunOutcome.Done:
                    _backoff.Reset();
                    _nextRetryAt = null;
                    _failedTrigger = null;
                    _retryTimer?.Change(Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
                    if (_deferred is { } deferred)
                        _pending = Stronger(_pending, deferred);
                    _deferred = null;
                    break;
                case SyncRunOutcome.Failed:
                    var wait = _backoff.Fail(result.RetryAfter);
                    _nextRetryAt = _lastRunEnded + wait;
                    _failedTrigger = Stronger(_failedTrigger, trigger);
                    _retryTimer?.Change(wait, Timeout.InfiniteTimeSpan);
                    break;
                case SyncRunOutcome.Cancelled when !_stop.IsCancellationRequested:
                    // Cancelled to let a command through; it runs again once the commands are done.
                    _pending = Stronger(_pending, trigger);
                    break;
            }
            nextRetry = _nextRetryAt;
        }

        try
        {
            _host.RunSettled(nextRetry);
        }
        catch (Exception ex)
        {
            _logger.Error("Sync", "Could not report the end of a sync run.", ex);
        }
    }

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
