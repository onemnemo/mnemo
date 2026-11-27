using System;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>A value read from the system that stays fresh for <paramref name="lifetime"/>. Not thread safe, so the caller holds its own lock.</summary>
internal sealed class TimedValue<T>(T initial, TimeSpan lifetime)
{
    private long _readAt;
    private bool _read;

    public T Value { get; set; } = initial;

    /// <summary>True when a read was stamped less than the lifetime ago.</summary>
    public bool IsFresh => _read && Environment.TickCount64 - _readAt < lifetime.TotalMilliseconds;

    /// <summary>Stamps a read now, whether or not it succeeds, so a failing read is not retried on every call.</summary>
    public void Stamp()
    {
        _read = true;
        _readAt = Environment.TickCount64;
    }
}
