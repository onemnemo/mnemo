using System.Collections.Concurrent;
using Mnemo.Core.Enums;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Sync;
using Mnemo.Host.Events;
using Mnemo.Host.Sync;
using Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;

namespace Mnemo.Host.Tests.Sync;

/// <summary>A clock whose timers fire only when the test moves time on.</summary>
public sealed class FakeTimeProvider : TimeProvider
{
    private readonly object _lock = new();
    private readonly List<FakeTimer> _timers = new();
    private DateTimeOffset _now = new(2026, 10, 25, 12, 0, 0, TimeSpan.Zero);

    public override DateTimeOffset GetUtcNow()
    {
        lock (_lock)
            return _now;
    }

    public override ITimer CreateTimer(TimerCallback callback, object? state, TimeSpan dueTime, TimeSpan period)
    {
        var timer = new FakeTimer(this, callback, state);
        lock (_lock)
            _timers.Add(timer);
        timer.Change(dueTime, period);
        return timer;
    }

    /// <summary>Moves time on, firing every timer that falls due on the way, in order.</summary>
    public void Advance(TimeSpan by)
    {
        DateTimeOffset end;
        lock (_lock)
            end = _now + by;
        while (true)
        {
            FakeTimer? next;
            lock (_lock)
            {
                next = _timers.Where(t => t.Due is { } due && due <= end).OrderBy(t => t.Due).FirstOrDefault();
                if (next is null)
                {
                    _now = end;
                    return;
                }
                _now = next.Due!.Value;
                next.Due = next.Period > TimeSpan.Zero ? _now + next.Period : null;
            }
            next.Fire();
        }
    }

    private void Remove(FakeTimer timer)
    {
        lock (_lock)
            _timers.Remove(timer);
    }

    private sealed class FakeTimer : ITimer
    {
        private readonly FakeTimeProvider _owner;
        private readonly TimerCallback _callback;
        private readonly object? _state;

        public FakeTimer(FakeTimeProvider owner, TimerCallback callback, object? state)
        {
            _owner = owner;
            _callback = callback;
            _state = state;
        }

        public DateTimeOffset? Due { get; set; }

        public TimeSpan Period { get; private set; }

        public void Fire() => _callback(_state);

        public bool Change(TimeSpan dueTime, TimeSpan period)
        {
            lock (_owner._lock)
            {
                Due = dueTime == Timeout.InfiniteTimeSpan ? null : _owner._now + dueTime;
                Period = period == Timeout.InfiniteTimeSpan ? TimeSpan.Zero : period;
            }
            return true;
        }

        public void Dispose() => _owner.Remove(this);

        public ValueTask DisposeAsync()
        {
            Dispose();
            return ValueTask.CompletedTask;
        }
    }
}

public sealed class MemorySecretStore : ISecretStore
{
    public ConcurrentDictionary<string, string> Values { get; } = new(StringComparer.Ordinal);

    public Task<string?> GetAsync(string key, CancellationToken cancellationToken) =>
        Task.FromResult(Values.TryGetValue(key, out var value) ? value : null);

    public Task SetAsync(string key, string value, CancellationToken cancellationToken)
    {
        Values[key] = value;
        return Task.CompletedTask;
    }

    public Task DeleteAsync(string key, CancellationToken cancellationToken)
    {
        Values.TryRemove(key, out _);
        return Task.CompletedTask;
    }
}

/// <summary>A cloud account over any transport. Sign-in succeeds at once unless told otherwise.</summary>
public sealed class FakeCloudAccount : ISyncCloudAccount
{
    private readonly MemorySecretStore _secrets;

    public FakeCloudAccount(ISyncTransport transport, MemorySecretStore secrets, bool signedIn = true)
    {
        Transport = transport;
        _secrets = secrets;
        if (signedIn)
            _secrets.Values[GoogleSecretKeys.RefreshToken] = "refresh";
    }

    public ISyncTransport Transport { get; }

    /// <summary>Thrown by the next sign-in instead of finishing it.</summary>
    public Exception? SignInError { get; set; }

    /// <summary>When set, a sign-in waits for this before it finishes, or for its cancellation.</summary>
    public TaskCompletionSource? HoldSignIn { get; set; }

    public GoogleSignInPages? LastPages { get; private set; }

    public int Resets { get; private set; }

    public Task<bool> IsSignedInAsync(CancellationToken cancellationToken) =>
        Task.FromResult(_secrets.Values.ContainsKey(GoogleSecretKeys.RefreshToken));

    public async Task SignInAsync(Func<Uri, Task> openBrowser, GoogleSignInPages pages, CancellationToken cancellationToken)
    {
        LastPages = pages;
        await openBrowser(new Uri("https://accounts.example.test/auth")).ConfigureAwait(false);
        if (HoldSignIn is { } hold)
            await hold.Task.WaitAsync(cancellationToken).ConfigureAwait(false);
        if (SignInError is { } error)
            throw error;
        _secrets.Values[GoogleSecretKeys.RefreshToken] = "refresh";
    }

    public Task SignOutAsync(CancellationToken cancellationToken)
    {
        _secrets.Values.TryRemove(GoogleSecretKeys.RefreshToken, out _);
        return Task.CompletedTask;
    }

    public Task ResetAsync()
    {
        Resets++;
        return Task.CompletedTask;
    }
}

/// <summary>An empty kind whose scan can be held open, to catch a run in the middle.</summary>
public sealed class HoldingAdapter : ISyncEntityAdapter
{
    public TaskCompletionSource? Hold { get; set; }

    public TaskCompletionSource Entered { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

    /// <summary>How long a cancelled scan takes to unwind, standing in for slow cleanup.</summary>
    public TimeSpan UnwindTime { get; set; }

    public bool Cancelled { get; private set; }

    public bool Exited { get; private set; }

    public string Kind => "hold";

    public int SchemaVersion => 1;

    public int Tier => 9;

    public async Task<IReadOnlyList<SyncEntity>> ScanAsync(CancellationToken cancellationToken)
    {
        if (Hold is { } hold)
        {
            Exited = false;
            Entered.TrySetResult();
            try
            {
                await hold.Task.WaitAsync(cancellationToken);
            }
            catch (OperationCanceledException)
            {
                Cancelled = true;
                await Task.Delay(UnwindTime, CancellationToken.None);
                Exited = true;
                throw;
            }
            Exited = true;
        }
        return Array.Empty<SyncEntity>();
    }

    public Task<SyncApplyResult> ApplyAsync(string entityId, string? body, string? expectedLocalBody, CancellationToken cancellationToken) =>
        Task.FromResult(new SyncApplyResult(SyncApplyStatus.Applied, body));

    public string Merge(SyncMergeInput input) => input.RemoteBody;
}

public sealed class RecordingEvents : IAppEventPublisher
{
    public ConcurrentQueue<AppEvent> Events { get; } = new();

    public int Publish(AppEvent evt)
    {
        Events.Enqueue(evt);
        return 1;
    }

    public IReadOnlyList<T> Of<T>(string type) => Events.Where(e => e.Type == type).Select(e => (T)e.Data!).ToList();
}

public sealed class SilentLogger : ILoggerService
{
    public ConcurrentQueue<string> Errors { get; } = new();

    public ConcurrentQueue<string> Lines { get; } = new();

    public void Log(LogLevel level, string category, string message, Exception? exception = null)
    {
        Lines.Enqueue(message);
        if (level >= LogLevel.Error)
            Errors.Enqueue(message + (exception is null ? "" : ": " + exception.Message));
    }
}
