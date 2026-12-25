using Mnemo.Host.Sync;
using Mnemo.Sync.Tests;

namespace Mnemo.Host.Tests.Sync;

public sealed class SyncInstanceTests
{
    [Fact]
    public async Task A_second_process_on_the_same_profile_never_runs_and_refuses_changes()
    {
        var remote = new FakeSyncStore();
        await using var first = new SyncRig(remote);
        await first.CreateAsync();
        await using var second = new SyncRig(remote, directory: first.Directory);

        await second.StartAsync();
        var status = second.Coordinator.GetStatus();
        var refused = Assert.Throws<SyncRefusedException>(() => second.Coordinator.SyncNow());
        second.Coordinator.Nudge("focus");

        Assert.Equal(SyncWire.OtherInstance, status.Availability);
        Assert.Equal("other_instance", refused.Code);
        Assert.Empty(second.Events.Events);
    }

    [Fact]
    public async Task Another_running_app_instance_keeps_sync_off_here()
    {
        await using var rig = new SyncRig(new FakeSyncStore(), anotherInstance: () => true);

        await rig.StartAsync();

        Assert.Equal(SyncWire.OtherInstance, rig.Coordinator.GetStatus().Availability);
    }

    [Fact]
    public async Task A_process_that_stands_down_for_another_instance_lets_go_of_the_sync_lock()
    {
        var remote = new FakeSyncStore();
        await using var standing = new SyncRig(remote, anotherInstance: () => true);
        await standing.StartAsync();
        await using var next = new SyncRig(remote, directory: standing.Directory);

        await next.StartAsync();

        Assert.Equal(SyncWire.Ready, next.Coordinator.GetStatus().Availability);
    }

    [Fact]
    public async Task A_damaged_state_file_leaves_sync_off_and_lets_the_app_start()
    {
        await using var rig = new SyncRig(new FakeSyncStore());
        Directory.CreateDirectory(rig.Directory);
        await File.WriteAllTextAsync(rig.StatePath, new string('x', 4096));

        await rig.StartAsync();

        Assert.Equal(SyncWire.Unsupported, rig.Coordinator.GetStatus().Availability);
        Assert.Contains(rig.Logger.Errors, e => e.Contains("sync state", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_lock_file_that_cannot_be_opened_is_not_mistaken_for_another_instance()
    {
        await using var rig = new SyncRig(new FakeSyncStore());
        Directory.CreateDirectory(Path.Combine(rig.Directory, Mnemo.Sync.Setup.SyncFiles.LockFileName));

        await rig.StartAsync();

        Assert.Equal(SyncWire.Unsupported, rig.Coordinator.GetStatus().Availability);
        Assert.Contains(rig.Logger.Errors, e => e.Contains("sync lock", StringComparison.Ordinal));
    }

    [Fact]
    public async Task An_unfinished_restore_reset_is_finished_before_sync_starts_and_blocks_it_while_it_cannot_be()
    {
        // Only Windows refuses to delete a file that is open.
        if (!OperatingSystem.IsWindows())
            return;

        var remote = new FakeSyncStore();
        await using var first = new SyncRig(remote);
        first.Rows.Put("r1", """{"v":1}""");
        await first.CreateAsync();
        await first.Coordinator.StopAsync(default);
        await first.Coordinator.DisposeAsync();
        var marker = Path.Combine(first.Directory, Mnemo.Sync.Setup.SyncRestoreReset.PendingMarkerName);
        await File.WriteAllTextAsync(marker, "");

        await using (var blocked = new SyncRig(remote, directory: first.Directory))
        {
            using (new FileStream(first.StatePath, FileMode.Open, FileAccess.Read, FileShare.None))
                await blocked.StartAsync();
            Assert.Equal(SyncWire.Unsupported, blocked.Coordinator.GetStatus().Availability);
            Assert.True(File.Exists(marker));
        }

        await using var finished = new SyncRig(remote, directory: first.Directory);
        await finished.StartAsync();

        Assert.Equal(SyncWire.Ready, finished.Coordinator.GetStatus().Availability);
        Assert.False(File.Exists(marker));
        Assert.False(File.Exists(first.StatePath));
        Assert.False(finished.Config.Enabled);
        Assert.Equal(SyncWire.NeedsLibrary, finished.Coordinator.GetStatus().State);
    }

    [Fact]
    public async Task Sync_stays_off_while_a_restore_is_unfinished()
    {
        var remote = new FakeSyncStore();
        await using var first = new SyncRig(remote);
        first.Rows.Put("r1", """{"v":1}""");
        await first.CreateAsync();
        await first.Coordinator.StopAsync(default);
        await first.Coordinator.DisposeAsync();

        await using var restored = new SyncRig(remote, directory: first.Directory, restoreUnfinished: () => true);
        await restored.StartAsync();

        Assert.Equal(SyncWire.Unsupported, restored.Coordinator.GetStatus().Availability);
        Assert.Throws<SyncRefusedException>(() => restored.Coordinator.SyncNow());
        Assert.True(File.Exists(first.StatePath));
    }

    [Fact]
    public async Task No_secret_store_is_unsupported_and_no_client_is_not_configured()
    {
        await using var bare = new SyncRig(new FakeSyncStore(), withSecrets: false);
        await using var unconfigured = new SyncRig(new FakeSyncStore(), configured: false);

        await bare.StartAsync();
        await unconfigured.StartAsync();
        var refused = Assert.Throws<SyncRefusedException>(() => unconfigured.Coordinator.Connect());

        Assert.Equal(SyncWire.Unsupported, bare.Coordinator.GetStatus().Availability);
        Assert.Equal(SyncWire.NotConfigured, unconfigured.Coordinator.GetStatus().Availability);
        Assert.Equal(SyncWire.Off, unconfigured.Coordinator.GetStatus().State);
        Assert.Equal("not_configured", refused.Code);
    }

    [Fact]
    public async Task Stopping_waits_for_the_worker_and_the_next_start_carries_on_from_the_kept_ring()
    {
        var remote = new FakeSyncStore();
        var time = new FakeTimeProvider();
        var first = new SyncRig(remote, time);
        first.Rows.Put("r1", """{"v":1}""");
        await first.CreateAsync();
        var directory = first.Directory;
        await first.Coordinator.StopAsync(default);
        await first.Coordinator.DisposeAsync();

        var again = new SyncRig(remote, time, directory: directory);
        try
        {
            again.Rows.Put("r1", """{"v":1}""");
            again.Rows.Put("r2", """{"v":2}""");
            foreach (var (key, value) in first.Secrets.Values)
                again.Secrets.Values[key] = value;
            await again.StartAsync();
            var resumed = await again.SettleAsync();

            Assert.Equal(SyncWire.Idle, resumed.State);
            Assert.Contains(remote.Objects.Keys, n => n.EndsWith("000000000002.chg", StringComparison.Ordinal));
        }
        finally
        {
            await again.DisposeAsync();
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public async Task Pausing_holds_every_automatic_run_until_sync_is_resumed()
    {
        var remote = new FakeSyncStore();
        await using var rig = new SyncRig(remote);
        rig.Rows.Put("r0", """{"v":0}""");
        await rig.CreateAsync();

        var paused = await rig.Coordinator.SetPausedAsync(true);
        rig.Rows.Put("r1", """{"v":1}""");
        rig.Time.Advance(TimeSpan.FromMinutes(31));
        rig.Coordinator.Nudge("online");
        await rig.SettleAsync();
        var held = remote.Objects.Keys.Count(n => n.EndsWith(".chg", StringComparison.Ordinal));
        await rig.Coordinator.SetPausedAsync(false);
        var resumed = await rig.SettleAsync();

        Assert.True(paused.UserPaused);
        Assert.Equal(SyncWire.Idle, paused.State);
        Assert.Equal(1, held);
        Assert.False(resumed.UserPaused);
        Assert.Equal(2, remote.Objects.Keys.Count(n => n.EndsWith(".chg", StringComparison.Ordinal)));
    }
}
