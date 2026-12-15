namespace Mnemo.Sync.Engine;

/// <summary>
/// How long sync waits after a failed run. The first wait is 30 seconds. After that it doubles from one minute up to
/// 30 minutes. Each wait varies by up to 20 percent so many devices that come back online do not retry at once. A
/// longer wait the cloud asked for is used instead, but never more than the cap.
/// </summary>
public sealed class SyncBackoff
{
    public static readonly TimeSpan Cap = TimeSpan.FromMinutes(30);

    private const double Jitter = 0.2;

    private static readonly TimeSpan[] Steps =
    {
        TimeSpan.FromSeconds(30),
        TimeSpan.FromMinutes(1),
        TimeSpan.FromMinutes(2),
        TimeSpan.FromMinutes(4),
        TimeSpan.FromMinutes(8),
        TimeSpan.FromMinutes(16),
        Cap,
    };

    private readonly Func<double> _random;

    /// <param name="random">A sample in [0, 1). Uses the shared random source when null.</param>
    public SyncBackoff(Func<double>? random = null)
    {
        _random = random ?? Random.Shared.NextDouble;
    }

    /// <summary>Failures since the last success.</summary>
    public int Failures { get; private set; }

    /// <summary>Counts one more failure and returns how long to wait before the next try.</summary>
    public TimeSpan Fail(TimeSpan? retryAfter = null)
    {
        var step = Steps[Math.Min(Failures, Steps.Length - 1)];
        Failures++;
        var spread = 1 + ((_random() * 2) - 1) * Jitter;
        var wait = TimeSpan.FromTicks(Math.Min((long)(step.Ticks * spread), Cap.Ticks));
        return retryAfter is { } asked && asked > wait ? (asked < Cap ? asked : Cap) : wait;
    }

    public void Reset() => Failures = 0;
}
