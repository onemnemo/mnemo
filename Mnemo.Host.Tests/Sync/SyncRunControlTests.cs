using Mnemo.Host.Sync;
using Mnemo.Infrastructure.Services.Sync.Engine;
using Mnemo.Infrastructure.Services.Sync.Setup;
using Mnemo.Infrastructure.Services.Sync.State;
using Mnemo.Infrastructure.Tests.Sync;

namespace Mnemo.Host.Tests.Sync;

public sealed class SyncRunControlTests
{
    [Fact]
    public async Task Pausing_during_a_run_cancels_it_and_no_automatic_run_follows()
    {
        var holding = new HoldingAdapter();
        await using var rig = new SyncRig(new FakeSyncStore(), extra: holding);
        await rig.CreateAsync();
        holding.Hold = new TaskCompletionSource();
        rig.Coordinator.SyncNow();
        await holding.Entered.Task.WaitAsync(TimeSpan.FromSeconds(10));
        holding.Hold = null;

        var paused = await rig.Coordinator.SetPausedAsync(true).WaitAsync(TimeSpan.FromSeconds(10));
        var settled = await rig.SettleAsync();

        Assert.True(holding.Cancelled);
        Assert.True(paused.UserPaused);
        Assert.Equal(SyncWire.Idle, settled.State);
    }

    [Fact]
    public async Task Stopping_returns_only_once_a_blocked_run_has_unwound()
    {
        var holding = new HoldingAdapter { UnwindTime = TimeSpan.FromMilliseconds(300) };
        await using var rig = new SyncRig(new FakeSyncStore(), extra: holding);
        await rig.CreateAsync();
        holding.Hold = new TaskCompletionSource();
        rig.Coordinator.SyncNow();
        await holding.Entered.Task.WaitAsync(TimeSpan.FromSeconds(10));

        await rig.Coordinator.StopAsync(default);

        Assert.True(holding.Cancelled);
        Assert.True(holding.Exited);
    }

    [Fact]
    public async Task A_yes_to_a_mass_delete_survives_a_command_that_cancels_its_run()
    {
        var holding = new HoldingAdapter();
        await using var rig = new SyncRig(new FakeSyncStore(), engine: new SyncOptions(BulkDeleteMinimum: 2, BulkDeleteFraction: 0.2), extra: holding);
        for (var i = 0; i < 5; i++)
            rig.Rows.Put("r" + i, """{"v":1}""");
        await rig.CreateAsync();
        foreach (var id in rig.Rows.Items.Keys.ToList())
            rig.Rows.Remove(id);
        rig.Coordinator.SyncNow();
        await rig.SettleAsync();

        holding.Hold = new TaskCompletionSource();
        await rig.Coordinator.ResolveAsync("confirmDeletes", null, false);
        await holding.Entered.Task.WaitAsync(TimeSpan.FromSeconds(10));
        holding.Hold = null;
        await rig.Coordinator.ProbeAsync().WaitAsync(TimeSpan.FromSeconds(10));
        var settled = await rig.SettleAsync();

        Assert.True(holding.Cancelled);
        Assert.Null(settled.Pause);
        Assert.Equal(SyncWire.Idle, settled.State);
    }

    [Fact]
    public async Task A_device_mid_run_when_the_cloud_is_replaced_stops_at_the_new_library_and_corrupts_nothing()
    {
        var remote = new FakeSyncStore();
        var holding = new HoldingAdapter();
        await using var a = new SyncRig(remote, extra: holding);
        await using var b = new SyncRig(remote);
        a.Rows.Put("r1", """{"v":1}""");
        await a.CreateAsync();
        await b.JoinAsync();

        holding.Hold = new TaskCompletionSource();
        a.Rows.Put("r2", """{"v":2}""");
        a.Coordinator.SyncNow();
        await holding.Entered.Task.WaitAsync(TimeSpan.FromSeconds(10));
        await b.Coordinator.TurnOffAsync(false);
        await b.Coordinator.ResolveAsync("replaceCloudLibrary", "a brand new passphrase", confirm: true);
        await b.SettleAsync();
        var before = new Dictionary<string, string>(b.Rows.Items);
        holding.Hold.SetResult();
        holding.Hold = null;
        await a.SettleAsync();
        a.Coordinator.SyncNow();
        var stopped = await a.SettleAsync();
        b.Coordinator.SyncNow();
        var other = await b.SettleAsync();

        Assert.Equal("libraryChanged", stopped.Pause?.Reason);
        Assert.Equal(before, b.Rows.Items);
        Assert.Null(other.Pause);
        Assert.Equal(SyncWire.Idle, other.State);
    }

    [Fact]
    public async Task Connecting_again_while_sync_runs_on_a_kept_sign_in_is_refused()
    {
        await using var rig = new SyncRig(new FakeSyncStore());
        await rig.CreateAsync();

        var refused = Assert.Throws<SyncRefusedException>(() => rig.Coordinator.Connect());

        Assert.Equal("already_connected", refused.Code);
        Assert.Empty(rig.Opened);
    }

    [Fact]
    public async Task Retrying_a_quarantine_against_a_replaced_library_shows_the_library_pause()
    {
        var remote = new FakeSyncStore();
        var first = new SyncRig(remote);
        first.Rows.Put("r1", """{"v":1}""");
        await first.CreateAsync();
        var directory = first.Directory;
        await first.Coordinator.StopAsync(default);
        await first.Coordinator.DisposeAsync();
        var store = new SqliteSyncStateStore(SyncFiles.StatePath(directory));
        var state = (await store.LoadAsync(default))!;
        state.Quarantined["elsewhere"] = "failed authentication";
        await store.SaveAsync(state, default);
        remote.Objects.Clear();
        await Mnemo.Infrastructure.Services.Sync.Crypto.LibrarySession.CreateNewAsync(
            new FakeSyncTransport(remote), "someone else's library", new("pbkdf2-sha256", 1000, ""), default);

        var again = new SyncRig(remote, directory: directory);
        try
        {
            foreach (var (key, value) in first.Secrets.Values)
                again.Secrets.Values[key] = value;
            await again.StartAsync();
            var started = again.Coordinator.GetStatus();
            var retried = await again.Coordinator.ResolveAsync("retryQuarantined", null, false);

            Assert.Equal(1, started.QuarantinedDevices);
            Assert.Equal("libraryChanged", retried.Pause?.Reason);
        }
        finally
        {
            await again.DisposeAsync();
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public async Task Every_pushed_status_has_a_newer_revision_than_the_one_before()
    {
        await using var rig = new SyncRig(new FakeSyncStore());
        rig.Rows.Put("r1", """{"v":1}""");
        await rig.CreateAsync();
        rig.Coordinator.SyncNow();
        var last = await rig.SettleAsync();

        var revisions = rig.Events.Of<SyncStatusDto>(SyncCoordinator.StatusEvent).Select(s => s.Revision).ToList();

        Assert.True(revisions.Count >= 4);
        Assert.Equal(revisions.OrderBy(r => r).Distinct(), revisions);
        Assert.Equal(revisions[^1], last.Revision);
    }
}
