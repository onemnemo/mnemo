using Mnemo.Sync.Engine;
using Xunit;

namespace Mnemo.Sync.Tests;

public sealed class SyncEngineApplyFailureTests
{
    [Fact]
    public async Task A_record_that_throws_stays_pending_while_the_others_apply()
    {
        var remote = new FakeSyncStore();
        var time = new ManualTimeProvider();
        var a = new SyncDevice("a", remote, time);
        var b = new SyncDevice("b", remote, time);
        a.Rows.Put("r1", "{\"n\":1}");
        a.Rows.Put("r2", "{\"n\":2}");
        a.Rows.Put("r3", "{\"n\":3}");
        await a.RunAsync();
        b.Rows.FailApplyFor = "r2";

        var failing = await b.RunAsync();

        Assert.Equal(1, failing.Failed);
        Assert.Equal(new SyncApplyFailure("row", "r2", nameof(InvalidOperationException)), Assert.Single(failing.Failures));
        Assert.Equal(1, failing.Pending);
        Assert.Equal(new[] { "r1", "r3" }, b.Rows.Items.Keys.Order(StringComparer.Ordinal));

        b.Rows.FailApplyFor = null;
        var healed = await b.RunAsync();

        Assert.Equal(0, healed.Failed);
        Assert.Equal(0, healed.Pending);
        Assert.Equal("{\"n\":2}", b.Rows.Items["r2"]);
    }
}
