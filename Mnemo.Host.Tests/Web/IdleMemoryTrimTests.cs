using Microsoft.AspNetCore.Http;
using Mnemo.Host.Web;
using Xunit;

namespace Mnemo.Host.Tests.Web;

public class IdleMemoryTrimTests
{
    private static readonly TimeSpan Never = TimeSpan.FromHours(1);

    private long _allocated;
    private int _collections;

    private IdleMemoryTrim Trim(TimeSpan idleAfter) => new(idleAfter, () => _allocated, () => Interlocked.Increment(ref _collections));

    private static DefaultHttpContext RequestTo(string path)
    {
        var context = new DefaultHttpContext();
        context.Request.Path = path;
        return context;
    }

    [Fact]
    public void Collects_once_for_each_large_stretch_of_allocation()
    {
        var trim = Trim(Never);

        _allocated = IdleMemoryTrim.WorthTrimmingBytes - 1;
        trim.TrimIfIdle();
        Assert.Equal(0, _collections);

        _allocated = IdleMemoryTrim.WorthTrimmingBytes;
        trim.TrimIfIdle();
        trim.TrimIfIdle();
        Assert.Equal(1, _collections);

        _allocated += IdleMemoryTrim.WorthTrimmingBytes;
        trim.TrimIfIdle();
        Assert.Equal(2, _collections);
    }

    [Fact]
    public async Task Waits_while_a_request_is_running()
    {
        var trim = Trim(Never);
        _allocated = IdleMemoryTrim.WorthTrimmingBytes;

        await trim.InvokeAsync(RequestTo("/api/notes"), () =>
        {
            trim.TrimIfIdle();
            return Task.CompletedTask;
        });
        Assert.Equal(0, _collections);

        trim.TrimIfIdle();
        Assert.Equal(1, _collections);
    }

    [Fact]
    public async Task An_open_event_stream_does_not_hold_it_back()
    {
        var trim = Trim(Never);
        _allocated = IdleMemoryTrim.WorthTrimmingBytes;
        var open = new TaskCompletionSource();
        var stream = trim.InvokeAsync(RequestTo("/api/events"), () => open.Task);

        trim.TrimIfIdle();
        Assert.Equal(1, _collections);

        open.SetResult();
        await stream;
    }

    [Fact]
    public async Task Runs_after_the_last_request_even_when_it_failed()
    {
        var trim = Trim(TimeSpan.FromMilliseconds(20));
        _allocated = IdleMemoryTrim.WorthTrimmingBytes;

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            trim.InvokeAsync(RequestTo("/api/notes"), () => throw new InvalidOperationException()));

        Assert.True(SpinWait.SpinUntil(() => Volatile.Read(ref _collections) == 1, TimeSpan.FromSeconds(10)));
    }
}
