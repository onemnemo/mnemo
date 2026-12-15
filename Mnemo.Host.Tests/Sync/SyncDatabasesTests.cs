using Mnemo.Host.Sync;
using Mnemo.Sync;
using Mnemo.Sync.Engine;
using Mnemo.Sync.Tests;

namespace Mnemo.Host.Tests.Sync;

/// <summary>
/// Sync does not turn on or run while the profile has a database because its row notes would reach other devices.
/// </summary>
public sealed class SyncDatabasesTests
{
    private sealed class Databases
    {
        public volatile bool Exist;
        public Exception? Fail;
        public int Reads;

        public Task<bool> ReadAsync(CancellationToken cancellationToken)
        {
            Interlocked.Increment(ref Reads);
            if (Fail is { } failure)
                throw failure;
            return Task.FromResult(Exist);
        }
    }

    private static int Changes(FakeSyncStore remote) =>
        remote.Objects.Keys.Count(name => name.EndsWith(".chg", StringComparison.Ordinal));

    [Theory]
    [InlineData("create")]
    [InlineData("join")]
    public async Task Turning_sync_on_is_refused_while_a_database_exists_and_nothing_is_linked(string mode)
    {
        var remote = new FakeSyncStore();
        var databases = new Databases { Exist = true };
        await using var rig = new SyncRig(remote, databasesExist: databases.ReadAsync);
        await rig.StartAsync();

        var refused = await Assert.ThrowsAsync<SyncRefusedException>(() => rig.Coordinator.EnableAsync(mode, SyncRig.Passphrase));

        Assert.Equal("databases_exist", refused.Code);
        Assert.Equal(409, refused.StatusCode);
        Assert.False(rig.Config.Enabled);
        Assert.Empty(remote.Objects);
        Assert.False(File.Exists(rig.StatePath));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task A_profile_whose_stored_config_has_sync_on_runs_at_start_only_when_no_database_exists(bool databasesExist)
    {
        var remote = new FakeSyncStore();
        var first = new SyncRig(remote);
        first.Rows.Put("r1", """{"v":1}""");
        await first.CreateAsync();
        var directory = first.Directory;
        await first.Coordinator.StopAsync(default);
        await first.Coordinator.DisposeAsync();
        var listsBefore = remote.ListCalls;

        var transport = new FakeSyncTransport(remote);
        var databases = new Databases { Exist = databasesExist };
        var again = new SyncRig(remote, directory: directory, transport: transport, databasesExist: databases.ReadAsync);
        try
        {
            again.Rows.Put("r1", """{"v":1}""");
            again.Rows.Put("r2", """{"v":2}""");
            foreach (var (key, value) in first.Secrets.Values)
                again.Secrets.Values[key] = value;
            await again.StartAsync();
            var status = await again.SettleAsync();

            if (databasesExist)
            {
                Assert.Equal(SyncWire.Paused, status.State);
                Assert.Equal(SyncWire.DatabasesExist, status.Pause?.Reason);
                Assert.Equal(0, transport.Puts);
                Assert.Empty(transport.Gets);
                Assert.Equal(listsBefore, remote.ListCalls);
            }
            else
            {
                Assert.Equal(SyncWire.Idle, status.State);
                Assert.Null(status.Pause);
                Assert.Contains(remote.Objects.Keys, name => name.EndsWith("000000000002.chg", StringComparison.Ordinal));
            }
        }
        finally
        {
            await again.DisposeAsync();
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public async Task A_database_made_after_sync_was_turned_on_pauses_the_next_run_before_it_reaches_the_cloud()
    {
        var remote = new FakeSyncStore();
        var databases = new Databases();
        await using var rig = new SyncRig(remote, databasesExist: databases.ReadAsync);
        rig.Rows.Put("r1", """{"v":1}""");
        await rig.CreateAsync();
        var changes = Changes(remote);

        databases.Exist = true;
        rig.Rows.Put("r2", """{"v":2}""");
        rig.Coordinator.SyncNow();
        var status = await rig.SettleAsync();

        Assert.Equal(SyncWire.Paused, status.State);
        Assert.Equal(SyncWire.DatabasesExist, status.Pause?.Reason);
        Assert.Null(status.Error);
        Assert.Equal(changes, Changes(remote));
    }

    [Fact]
    public async Task A_database_made_between_the_refusal_check_and_the_first_run_pauses_that_run()
    {
        var remote = new FakeSyncStore();
        var reads = 0;
        await using var rig = new SyncRig(remote, databasesExist: _ => Task.FromResult(Interlocked.Increment(ref reads) > 1));
        rig.Rows.Put("r1", """{"v":1}""");

        var status = await rig.CreateAsync();

        Assert.Equal(SyncWire.Paused, status.State);
        Assert.Equal(SyncWire.DatabasesExist, status.Pause?.Reason);
        Assert.Equal(0, Changes(remote));
    }

    [Fact]
    public async Task Once_the_databases_are_gone_a_manual_run_goes_ahead_and_clears_the_pause_while_other_triggers_wait()
    {
        var remote = new FakeSyncStore();
        var databases = new Databases();
        var transport = new FakeSyncTransport(remote);
        await using var rig = new SyncRig(remote, transport: transport, databasesExist: databases.ReadAsync);
        await rig.CreateAsync();
        databases.Exist = true;
        rig.Rows.Put("r1", """{"v":1}""");
        rig.Coordinator.SyncNow();
        await rig.SettleAsync();
        var puts = transport.Puts;

        databases.Exist = false;
        rig.Coordinator.Nudge("online");
        var waiting = await rig.SettleAsync();
        var putsWhileWaiting = transport.Puts;
        rig.Coordinator.SyncNow();
        var resumed = await rig.SettleAsync();

        Assert.Equal(SyncWire.DatabasesExist, waiting.Pause?.Reason);
        Assert.Equal(puts, putsWhileWaiting);
        Assert.Equal(SyncWire.Idle, resumed.State);
        Assert.Null(resumed.Pause);
        Assert.Equal(1, Changes(remote));
    }

    [Fact]
    public async Task Once_the_databases_are_gone_the_slow_timer_clears_the_pause_by_itself()
    {
        var remote = new FakeSyncStore();
        var databases = new Databases();
        await using var rig = new SyncRig(remote, databasesExist: databases.ReadAsync);
        await rig.CreateAsync();
        databases.Exist = true;
        rig.Rows.Put("r1", """{"v":1}""");
        rig.Coordinator.SyncNow();
        var paused = await rig.SettleAsync();

        databases.Exist = false;
        rig.Time.Advance(SyncPlanner.FullInterval);
        var resumed = await rig.SettleAsync();

        Assert.Equal(SyncWire.DatabasesExist, paused.Pause?.Reason);
        Assert.Equal(SyncWire.Idle, resumed.State);
        Assert.Null(resumed.Pause);
        Assert.Equal(1, Changes(remote));
    }

    [Fact]
    public async Task A_slow_timer_does_not_clear_the_databases_pause_while_the_user_has_paused_sync()
    {
        var remote = new FakeSyncStore();
        var databases = new Databases();
        var transport = new FakeSyncTransport(remote);
        await using var rig = new SyncRig(remote, transport: transport, databasesExist: databases.ReadAsync);
        await rig.CreateAsync();
        await rig.Coordinator.SetPausedAsync(true);
        databases.Exist = true;
        rig.Rows.Put("r1", """{"v":1}""");
        rig.Coordinator.SyncNow();
        var paused = await rig.SettleAsync();
        var puts = transport.Puts;

        databases.Exist = false;
        rig.Time.Advance(SyncPlanner.FullInterval);
        var waiting = await rig.SettleAsync();

        Assert.Equal(SyncWire.DatabasesExist, paused.Pause?.Reason);
        Assert.True(waiting.UserPaused);
        Assert.Equal(SyncWire.DatabasesExist, waiting.Pause?.Reason);
        Assert.Equal(puts, transport.Puts);
        Assert.Equal(0, Changes(remote));
    }

    [Fact]
    public async Task A_failed_look_for_databases_is_a_retryable_error_and_neither_a_pause_nor_a_run()
    {
        var remote = new FakeSyncStore();
        var databases = new Databases();
        await using var rig = new SyncRig(remote, databasesExist: databases.ReadAsync);
        await rig.CreateAsync();

        databases.Fail = new InvalidOperationException("the database file is busy");
        rig.Rows.Put("r1", """{"v":1}""");
        rig.Coordinator.SyncNow();
        var failed = await rig.SettleAsync();
        var changes = Changes(remote);

        databases.Fail = null;
        rig.Coordinator.SyncNow();
        var recovered = await rig.SettleAsync();

        Assert.Equal(SyncWire.Retrying, failed.State);
        Assert.Null(failed.Pause);
        Assert.Equal("internal", failed.Error?.Code);
        Assert.Equal(0, changes);
        Assert.Equal(SyncWire.Idle, recovered.State);
        Assert.Equal(1, Changes(remote));
    }
}
