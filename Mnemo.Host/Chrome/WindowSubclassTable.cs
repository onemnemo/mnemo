using System;
using System.Collections.Concurrent;

namespace Mnemo.Host.Chrome;

internal delegate IntPtr WindowProc(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);

/// <summary>The native function pointer does not keep its delegate alive and the delegate must stay rooted while the handle can receive messages.</summary>
internal sealed class WindowSubclassTable
{
    private readonly ConcurrentDictionary<IntPtr, Entry> _entries = new();

    public int Count => _entries.Count;

    /// <summary>Returns the delegate itself so the caller installs the same rooted instance.</summary>
    public WindowProc Add(IntPtr hwnd, WindowProc subclass, IntPtr previous)
    {
        _entries[hwnd] = new Entry(subclass, previous);
        return subclass;
    }

    public IntPtr PreviousProc(IntPtr hwnd) =>
        _entries.TryGetValue(hwnd, out var entry) ? entry.Previous : IntPtr.Zero;

    // Atomic so a handle cannot be released twice.
    public IntPtr Remove(IntPtr hwnd) =>
        _entries.TryRemove(hwnd, out var entry) ? entry.Previous : IntPtr.Zero;

    private sealed record Entry(WindowProc Subclass, IntPtr Previous);
}
