using System;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>Not thread safe so the caller holds its own lock.</summary>
internal sealed class TimedValue<T>(T initial, TimeSpan lifetime)
{
    private long _readAt;
    private bool _read;

    public T Value { get; set; } = initial;

    public bool IsFresh => _read && Environment.TickCount64 - _readAt < lifetime.TotalMilliseconds;

    /// <summary>Stamped even when the read fails so a failing read is not retried on every call.</summary>
    public void Stamp()
    {
        _read = true;
        _readAt = Environment.TickCount64;
    }
}
