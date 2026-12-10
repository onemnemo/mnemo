using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;

namespace Mnemo.Host.Web;

/// <summary>
/// Gives memory back once requests stop. Reading or saving a long note leaves hundreds of megabytes behind,
/// and the runtime only collects them when something allocates again, which an idle app does not.
/// </summary>
internal sealed class IdleMemoryTrim
{
    public static readonly TimeSpan IdleAfter = TimeSpan.FromSeconds(10);

    // Ordinary use stays below this, so a short pause between clicks never costs a full collection.
    public const long WorthTrimmingBytes = 64L * 1024 * 1024;

    private readonly TimeSpan _idleAfter;
    private readonly Func<long> _allocated;
    private readonly Action _collect;
    private readonly Timer _timer;
    private int _running;
    private long _allocatedAtTrim;

    public IdleMemoryTrim()
        : this(IdleAfter, () => GC.GetTotalAllocatedBytes(), CollectAndRelease)
    {
    }

    internal IdleMemoryTrim(TimeSpan idleAfter, Func<long> allocated, Action collect)
    {
        _idleAfter = idleAfter;
        _allocated = allocated;
        _collect = collect;
        _timer = new Timer(_ => TrimIfIdle());
    }

    public async Task InvokeAsync(HttpContext context, Func<Task> next)
    {
        // The event stream stays open for as long as the window does.
        if (context.Request.Path.StartsWithSegments("/api/events"))
        {
            await next().ConfigureAwait(false);
            return;
        }

        Interlocked.Increment(ref _running);
        try
        {
            await next().ConfigureAwait(false);
        }
        finally
        {
            Interlocked.Decrement(ref _running);
            _timer.Change(_idleAfter, Timeout.InfiniteTimeSpan);
        }
    }

    internal void TrimIfIdle()
    {
        // The request that is still running starts the wait again when it ends.
        if (Volatile.Read(ref _running) > 0)
            return;

        var allocated = _allocated();
        if (allocated - _allocatedAtTrim < WorthTrimmingBytes)
            return;

        _allocatedAtTrim = allocated;
        _collect();
    }

    // Aggressive is the only mode that also returns the freed memory to the system.
    private static void CollectAndRelease() =>
        GC.Collect(GC.MaxGeneration, GCCollectionMode.Aggressive, blocking: true, compacting: true);
}
