using Mnemo.Host.Sync;
using Mnemo.Infrastructure.Services.Sync.Setup;
using Mnemo.Infrastructure.Tests.Sync;

namespace Mnemo.Host.Tests.Sync;

public sealed class SyncLinkTests
{
    [Fact]
    public async Task A_device_that_creates_and_one_that_joins_end_with_the_same_items()
    {
        var remote = new FakeSyncStore();
        await using var a = new SyncRig(remote);
        await using var b = new SyncRig(remote);
        a.Rows.Put("r1", """{"v":1}""");

        var created = await a.CreateAsync();
        var joined = await b.JoinAsync();
        b.Rows.Put("r2", """{"v":2}""");
        b.Coordinator.SyncNow();
        await b.SettleAsync();
        a.Coordinator.SyncNow();
        await a.SettleAsync();

        Assert.Equal(SyncWire.Idle, created.State);
        Assert.Equal(SyncWire.Idle, joined.State);
        Assert.Equal(a.Rows.Items, b.Rows.Items);
        Assert.Equal(2, a.Rows.Items.Count);
        Assert.NotNull(a.Coordinator.GetStatus().LastSyncedAt);
    }

    [Fact]
    public async Task Joining_an_empty_cloud_creates_nothing()
    {
        var remote = new FakeSyncStore();
        await using var rig = new SyncRig(remote);
        await rig.StartAsync();

        var refused = await Assert.ThrowsAsync<SyncRefusedException>(() => rig.Coordinator.EnableAsync("join", SyncRig.Passphrase));

        Assert.Equal("no_library", refused.Code);
        Assert.Empty(remote.Objects);
        Assert.False(rig.Config.Enabled);
    }

    [Fact]
    public async Task Joining_opens_a_library_the_cloud_listing_does_not_show_yet()
    {
        var remote = new FakeSyncStore();
        await using var a = new SyncRig(remote);
        await a.CreateAsync();
        var lagging = new FakeSyncTransport(remote) { HideFromListings = n => n.StartsWith("library/", StringComparison.Ordinal) };
        await using var b = new SyncRig(remote, transport: lagging);

        var joined = await b.JoinAsync();

        Assert.Equal(SyncWire.Idle, joined.State);
    }

    [Fact]
    public async Task Creating_refuses_a_cloud_that_already_holds_a_library()
    {
        var remote = new FakeSyncStore();
        await using var a = new SyncRig(remote);
        await a.CreateAsync();
        await using var b = new SyncRig(remote);
        await b.StartAsync();
        var before = remote.Objects.Keys.ToList();

        var refused = await Assert.ThrowsAsync<SyncRefusedException>(() => b.Coordinator.EnableAsync("create", "another long passphrase"));

        Assert.Equal("library_exists", refused.Code);
        Assert.Equal(before, remote.Objects.Keys.ToList());
        Assert.False(b.Secrets.Values.ContainsKey(SyncFiles.RingSecretKey));
    }

    [Fact]
    public async Task A_short_passphrase_is_refused_before_anything_is_written()
    {
        var remote = new FakeSyncStore();
        await using var rig = new SyncRig(remote);
        await rig.StartAsync();

        var refused = await Assert.ThrowsAsync<SyncRefusedException>(() => rig.Coordinator.EnableAsync("create", "short"));

        Assert.Equal("weak_passphrase", refused.Code);
        Assert.Equal(400, refused.StatusCode);
        Assert.Empty(remote.Objects);
    }

    [Fact]
    public async Task A_wrong_passphrase_keeps_nothing()
    {
        var remote = new FakeSyncStore();
        await using var a = new SyncRig(remote);
        await a.CreateAsync();
        await using var b = new SyncRig(remote);
        await b.StartAsync();

        var refused = await Assert.ThrowsAsync<SyncRefusedException>(() => b.Coordinator.EnableAsync("join", "not the passphrase"));

        Assert.Equal("wrong_passphrase", refused.Code);
        Assert.False(b.Secrets.Values.ContainsKey(SyncFiles.RingSecretKey));
        Assert.False(b.Config.Enabled);
        Assert.False(File.Exists(b.StatePath));
    }

    [Fact]
    public async Task The_key_ring_is_kept_and_the_passphrase_never_is()
    {
        var remote = new FakeSyncStore();
        await using var a = new SyncRig(remote);
        await a.CreateAsync();
        await using var b = new SyncRig(remote);
        await b.JoinAsync();

        foreach (var rig in new[] { a, b })
        {
            Assert.True(rig.Secrets.Values.ContainsKey(SyncFiles.RingSecretKey));
            Assert.DoesNotContain(rig.Secrets.Values.Values, v => v.Contains(SyncRig.Passphrase, StringComparison.Ordinal));
            var config = await File.ReadAllTextAsync(Path.Combine(rig.Directory, SyncFiles.ConfigFileName));
            Assert.DoesNotContain(SyncRig.Passphrase, config, StringComparison.Ordinal);
        }
        Assert.DoesNotContain(SyncRig.Passphrase, new SyncEndpoints.EnableRequest("join", SyncRig.Passphrase).ToString(), StringComparison.Ordinal);
        Assert.DoesNotContain(SyncRig.Passphrase, new SyncEndpoints.ResolveRequest("unlock", SyncRig.Passphrase, true).ToString(), StringComparison.Ordinal);
    }
}
