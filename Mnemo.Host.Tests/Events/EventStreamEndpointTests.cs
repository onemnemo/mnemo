using Mnemo.Host.Events;
using Xunit;

namespace Mnemo.Host.Tests.Events;

public sealed class EventStreamEndpointTests
{
    private static readonly TimeSpan Bound = TimeSpan.FromSeconds(3);

    [Fact]
    public async Task APublishedEventReachesTheOpenStream()
    {
        await using var harness = new EventStreamHttpHarness();
        await harness.StartAsync();

        using var response = await harness.OpenStreamAsync();
        await using var body = await response.Content.ReadAsStreamAsync();

        var greet = await EventStreamHttpHarness.ReadFrameAsync(body, Bound);
        Assert.Contains("event: hello", greet);

        harness.Hub.Publish(new AppEvent("toast", new { text = "hi" }));

        var pushed = await EventStreamHttpHarness.ReadFrameAsync(body, Bound);
        Assert.Contains("event: toast", pushed);
    }

    [Fact]
    public async Task TheStreamEndsWhenTheHostBeginsStopping()
    {
        await using var harness = new EventStreamHttpHarness();
        await harness.StartAsync();

        using var response = await harness.OpenStreamAsync();
        await using var body = await response.Content.ReadAsStreamAsync();

        var greet = await EventStreamHttpHarness.ReadFrameAsync(body, Bound);
        Assert.Contains("event: hello", greet);

        harness.Lifetime.StopApplication();

        Assert.True(
            await EventStreamHttpHarness.ReachedEndOfStreamAsync(body, Bound),
            "the stream was still open after the host began stopping");
    }

    [Fact]
    public async Task AStreamOpenedWhileTheHostIsStoppingEndsAtOnce()
    {
        await using var harness = new EventStreamHttpHarness();
        await harness.StartAsync();

        harness.Lifetime.StopApplication();

        using var response = await harness.OpenStreamAsync();
        await using var body = await response.Content.ReadAsStreamAsync();

        Assert.True(
            await EventStreamHttpHarness.ReachedEndOfStreamAsync(body, Bound),
            "a stream opened after the host began stopping stayed open");
    }

    [Fact]
    public async Task TheStreamStillEndsWhenTheClientGoesAway()
    {
        await using var harness = new EventStreamHttpHarness();
        await harness.StartAsync();

        using var request = new CancellationTokenSource();
        var response = await harness.OpenStreamAsync(request.Token);
        var body = await response.Content.ReadAsStreamAsync();

        var greet = await EventStreamHttpHarness.ReadFrameAsync(body, Bound);
        Assert.Contains("event: hello", greet);
        Assert.Equal(1, harness.Hub.Publish(new AppEvent("toast", new { text = "hi" })));

        await request.CancelAsync();
        response.Dispose();

        Assert.True(
            await SubscriberCountFellToNoneAsync(harness, Bound),
            "the subscription outlived the client that opened it");
    }

    private static async Task<bool> SubscriberCountFellToNoneAsync(EventStreamHttpHarness harness, TimeSpan bound)
    {
        var deadline = DateTime.UtcNow + bound;
        while (DateTime.UtcNow < deadline)
        {
            if (harness.Hub.Publish(new AppEvent("toast", new { text = "hi" })) == 0)
                return true;

            await Task.Delay(20);
        }

        return false;
    }
}
