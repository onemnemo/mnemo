using Mnemo.Infrastructure.Services.Sync.Engine;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>The engine says when a run starts real work, so a look that finds nothing can stay out of sight.</summary>
public sealed class SyncRunWorkingTests
{
    private static async Task<int> RunCountingAsync(SyncDevice device, ManualTimeProvider time, SyncScan? scan = null)
    {
        var library = await LibraryTestKit.OpenOrCreateAsync(device.Transport, SyncDevice.Passphrase, 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
        var calls = 0;
        var engine = new SyncEngine(device.Transport, library, new[] { device.Rows, device.Docs }, device.State, time, device.Id)
        {
            Working = () => calls++,
        };
        await engine.SyncOnceAsync(default, scan: scan);
        return calls;
    }

    [Fact]
    public async Task Only_runs_that_send_or_fetch_report_work_and_each_does_so_once()
    {
        var remote = new FakeSyncStore();
        var time = new ManualTimeProvider();
        var a = new SyncDevice("a", remote, time);
        var b = new SyncDevice("b", remote, time);
        a.Rows.Put("r1", "{\"n\":1}");
        a.Rows.Put("r2", "{\"n\":2}");

        Assert.Equal(1, await RunCountingAsync(a, time));
        Assert.Equal(1, await RunCountingAsync(b, time));
        Assert.Equal(0, await RunCountingAsync(a, time));
        Assert.Equal(0, await RunCountingAsync(b, time, SyncScan.None));

        a.Rows.Put("r1", "{\"n\":3}");
        Assert.Equal(1, await RunCountingAsync(a, time));
        Assert.Equal(1, await RunCountingAsync(b, time, SyncScan.None));
        Assert.Equal("{\"n\":3}", b.Rows.Items["r1"]);
    }
}
