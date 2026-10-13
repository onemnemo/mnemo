using System;
using System.Threading;

namespace Mnemo.Core.Services;

/// <summary>Names the window behind the write in progress, so a change notice can say whose it was.</summary>
public interface IChangeOriginAccessor
{
    /// <summary>The origin of the write running on this async flow, or null when it has none.</summary>
    string? Current { get; }

    /// <summary>Marks everything on this async flow as written by <paramref name="origin"/> until disposed.</summary>
    IDisposable Use(string? origin);
}

/// <inheritdoc />
public sealed class ChangeOriginAccessor : IChangeOriginAccessor
{
    private static readonly AsyncLocal<string?> Slot = new();

    public string? Current => Slot.Value;

    public IDisposable Use(string? origin)
    {
        var previous = Slot.Value;
        Slot.Value = origin;
        return new Restore(previous);
    }

    private sealed class Restore(string? previous) : IDisposable
    {
        public void Dispose() => Slot.Value = previous;
    }
}
