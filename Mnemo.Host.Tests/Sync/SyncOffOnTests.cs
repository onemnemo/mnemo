using Mnemo.Host.Sync;
using Mnemo.Infrastructure.Services.Sync.Setup;
using Mnemo.Infrastructure.Tests.Sync;

namespace Mnemo.Host.Tests.Sync;

public sealed class SyncOffOnTests
{
    [Fact]
    public async Task An_item_deleted_while_sync_was_off_stays_deleted_when_it_is_turned_on_again()
    {
        var remote = new FakeSyncStore();
        await using var a = new SyncRig(remote);
        await using var b = new SyncRig(remote);
        a.Rows.Put("r1", """{"v":1}""");
        a.Rows.Put("r2", """{"v":2}""");
        await a.CreateAsync();
        await b.JoinAsync();

        var off = await a.Coordinator.TurnOffAsync(signOut: false);
        a.Rows.Remove("r1");
        await a.Coordinator.EnableAsync("join", SyncRig.Passphrase);
        await a.SettleAsync();
        b.Coordinator.SyncNow();
        await b.SettleAsync();

        Assert.Equal(SyncWire.NeedsLibrary, off.State);
        Assert.True(File.Exists(a.StatePath));
        Assert.False(a.Rows.Items.ContainsKey("r1"));
        Assert.False(b.Rows.Items.ContainsKey("r1"));
        Assert.True(b.Rows.Items.ContainsKey("r2"));
    }

    [Fact]
    public async Task Turning_off_drops_the_key_ring_and_signing_out_forgets_the_account()
    {
        var remote = new FakeSyncStore();
        await using var a = new SyncRig(remote);
        await a.CreateAsync();

        var off = await a.Coordinator.TurnOffAsync(signOut: true);

        Assert.Equal(SyncWire.Off, off.State);
        Assert.False(off.Account.Connected);
        Assert.False(a.Secrets.Values.ContainsKey(SyncFiles.RingSecretKey));
        Assert.False(a.Config.Enabled);
        Assert.True(File.Exists(a.StatePath));
    }

    [Fact]
    public async Task A_different_cloud_library_is_never_merged_until_the_user_chooses_and_the_add_brings_the_items()
    {
        var remote = new FakeSyncStore();
        await using var a = new SyncRig(remote);
        await using var b = new SyncRig(remote);
        a.Rows.Put("r1", """{"v":1}""");
        a.Docs.Put("d1", """{"blocks":[]}""");
        await a.CreateAsync();
        await b.JoinAsync();

        await b.Coordinator.TurnOffAsync(false);
        await b.Coordinator.ResolveAsync("replaceCloudLibrary", "a brand new passphrase", confirm: true);
        await b.SettleAsync();

        a.Coordinator.SyncNow();
        var paused = await a.SettleAsync();
        var objects = remote.Objects.Count;
        a.Coordinator.SyncNow();
        a.Time.Advance(TimeSpan.FromMinutes(31));
        await a.SettleAsync();

        Assert.Equal(SyncWire.Paused, paused.State);
        Assert.Equal("libraryChanged", paused.Pause!.Reason);
        Assert.Equal(1, paused.Pause.LocalItems!["row"]);
        Assert.Equal(1, paused.Pause.LocalItems["doc"]);
        Assert.Equal(objects, remote.Objects.Count);

        var asked = await Assert.ThrowsAsync<SyncRefusedException>(() => a.Coordinator.ResolveAsync("addToLibrary", null, false));
        Assert.Equal("passphrase_required", asked.Code);
        var wrong = await Assert.ThrowsAsync<SyncRefusedException>(() => a.Coordinator.ResolveAsync("addToLibrary", "not it at all", false));
        Assert.Equal("wrong_passphrase", wrong.Code);

        a.Rows.Put("only-on-a", """{"v":9}""");
        await a.Coordinator.ResolveAsync("addToLibrary", "a brand new passphrase", false);
        var added = await a.SettleAsync();
        b.Coordinator.SyncNow();
        await b.SettleAsync();

        Assert.Equal(SyncWire.Idle, added.State);
        Assert.True(b.Rows.Items.ContainsKey("only-on-a"));
        Assert.Equal(a.Rows.Items, b.Rows.Items);
    }

    [Fact]
    public async Task Replacing_the_cloud_library_needs_the_confirm_and_a_new_passphrase()
    {
        var remote = new FakeSyncStore();
        await using var a = new SyncRig(remote);
        a.Rows.Put("r1", """{"v":1}""");
        await a.CreateAsync();
        await a.Coordinator.TurnOffAsync(false);

        var unconfirmed = await Assert.ThrowsAsync<SyncRefusedException>(() =>
            a.Coordinator.ResolveAsync("replaceCloudLibrary", "a brand new passphrase", confirm: false));
        var weak = await Assert.ThrowsAsync<SyncRefusedException>(() =>
            a.Coordinator.ResolveAsync("replaceCloudLibrary", "short", confirm: true));
        var oldChanges = remote.Objects.Keys.Where(n => n.StartsWith("devices/", StringComparison.Ordinal)).ToList();
        var oldHeader = remote.Objects["library/00000001.json"];
        await a.Coordinator.ResolveAsync("replaceCloudLibrary", "a brand new passphrase", confirm: true);
        var settled = await a.SettleAsync();

        Assert.Equal("confirm_required", unconfirmed.Code);
        Assert.Equal("weak_passphrase", weak.Code);
        Assert.Equal(SyncWire.Idle, settled.State);
        Assert.NotEmpty(oldChanges);
        Assert.DoesNotContain(oldChanges, remote.Objects.ContainsKey);
        Assert.NotEqual(oldHeader, remote.Objects["library/00000001.json"]);
    }
}
