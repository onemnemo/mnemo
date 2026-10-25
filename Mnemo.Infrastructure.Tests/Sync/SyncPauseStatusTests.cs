using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Engine;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class SyncPauseStatusTests
{
    [Fact]
    public async Task A_full_cloud_pauses_the_run_and_keeps_the_sealed_changes_for_later()
    {
        var remote = new FakeSyncStore();
        var a = new SyncDevice("a", remote, new ManualTimeProvider());
        await a.RunAsync();
        a.Rows.Put("r1", "{\"n\":1}");
        a.Transport.FailPuts = SyncTransportFailure.QuotaExceeded;

        var ex = await Assert.ThrowsAsync<SyncPausedException>(() => a.RunAsync());

        Assert.Equal(SyncPauseReason.StorageFull, ex.Reason);

        a.Transport.FailPuts = null;
        await a.RunAsync();
        var b = new SyncDevice("b", remote, new ManualTimeProvider());
        await b.RunAsync();
        Assert.Equal("{\"n\":1}", b.Rows.Items["r1"]);
    }

    [Fact]
    public async Task A_refused_sign_in_pauses_the_run_as_signed_out()
    {
        var remote = new FakeSyncStore();
        var a = new SyncDevice("a", remote, new ManualTimeProvider());
        await a.RunAsync();
        a.Rows.Put("r1", "{\"n\":1}");
        a.Transport.FailPuts = SyncTransportFailure.Unauthorized;

        var ex = await Assert.ThrowsAsync<SyncPausedException>(() => a.RunAsync());

        Assert.Equal(SyncPauseReason.SignedOut, ex.Reason);
    }

    [Fact]
    public async Task A_change_set_the_cloud_refuses_for_size_pauses_and_waits_in_the_outbox()
    {
        var remote = new FakeSyncStore();
        var a = new SyncDevice("a", remote, new ManualTimeProvider());
        await a.RunAsync();
        var body = "{\"text\":\"" + string.Concat(Enumerable.Range(0, 100).Select(i => Guid.NewGuid().ToString("N"))) + "\"}";
        a.Rows.Put("r1", body);
        a.Transport.RefuseBeyondBytes = 1000;

        var ex = await Assert.ThrowsAsync<SyncPausedException>(() => a.RunAsync());

        Assert.Equal(SyncPauseReason.ChangesTooLarge, ex.Reason);
        a.Transport.RefuseBeyondBytes = null;
        await a.RunAsync();
        var b = new SyncDevice("b", remote, new ManualTimeProvider());
        await b.RunAsync();
        Assert.Equal(a.Rows.Items["r1"], b.Rows.Items["r1"]);
    }
}
