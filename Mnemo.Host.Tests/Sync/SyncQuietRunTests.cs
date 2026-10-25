using Mnemo.Host.Sync;
using Mnemo.Infrastructure.Services.Sync.Engine;
using Mnemo.Infrastructure.Tests.Sync;

namespace Mnemo.Host.Tests.Sync;

/// <summary>Background looks that find nothing stay out of sight and cost no whole run.</summary>
public sealed class SyncQuietRunTests
{
    private static int SyncingShown(SyncRig rig) =>
        rig.Events.Events.Count(e => e.Type == SyncCoordinator.StatusEvent && e.Data is SyncStatusDto { State: SyncWire.Syncing });

    /// <summary>Every whole run reads the library header, so header reads count whole runs.</summary>
    private static int HeaderReads(SyncRig rig) =>
        ((FakeSyncTransport)rig.Transport).Gets.Count(n => n.StartsWith("library/", StringComparison.Ordinal));

    private static async Task<(FakeSyncStore Remote, SyncRig A, SyncRig B)> PairAsync()
    {
        var remote = new FakeSyncStore();
        var a = new SyncRig(remote);
        var b = new SyncRig(remote);
        await a.CreateAsync();
        await b.JoinAsync();
        return (remote, a, b);
    }

    [Fact]
    public async Task A_remote_timer_that_finds_nothing_never_shows_syncing_and_one_that_finds_an_edit_does()
    {
        var (remote, a, b) = await PairAsync();
        await using var _a = a;
        await using var _b = b;
        b.Events.Events.Clear();
        var reads = HeaderReads(b);
        b.Time.Advance(SyncPlanner.RemoteInterval);
        await b.SettleAsync();
        var lists = remote.ListCalls;

        b.Time.Advance(SyncPlanner.RemoteInterval);
        await b.SettleAsync();
        Assert.Equal(0, SyncingShown(b));
        Assert.Equal(reads, HeaderReads(b));
        Assert.Equal(lists + 2, remote.ListCalls);
        Assert.Equal(SyncWire.Idle, b.Coordinator.GetStatus().State);

        a.Rows.Put("r1", """{"v":1}""");
        a.Coordinator.SyncNow();
        await a.SettleAsync();
        b.Time.Advance(SyncPlanner.RemoteInterval);
        await b.SettleAsync();

        Assert.Equal("""{"v":1}""", b.Rows.Items["r1"]);
        Assert.True(SyncingShown(b) >= 1);
        Assert.Equal(reads + 1, HeaderReads(b));
        Assert.Equal(SyncWire.Idle, b.Coordinator.GetStatus().State);
    }

    [Fact]
    public async Task The_change_timer_armed_by_a_runs_own_applies_costs_no_whole_run()
    {
        var (_, a, b) = await PairAsync();
        await using var _a = a;
        await using var _b = b;
        a.Rows.Put("r1", """{"v":1}""");
        a.Coordinator.SyncNow();
        await a.SettleAsync();

        b.Rows.BeforeApply = () => b.Hints.Changed("row", "r1");
        b.Time.Advance(SyncPlanner.RemoteInterval);
        await b.SettleAsync();
        Assert.True(b.Rows.Items.ContainsKey("r1"));
        var reads = HeaderReads(b);
        b.Events.Events.Clear();

        b.Time.Advance(SyncPlanner.ChangeDelay);
        await b.SettleAsync();

        Assert.Equal(reads, HeaderReads(b));
        Assert.Equal(0, SyncingShown(b));
    }

    [Fact]
    public async Task An_empty_change_timer_still_looks_for_remote_edits_it_stood_in_for()
    {
        var (_, a, b) = await PairAsync();
        await using var _a = a;
        await using var _b = b;
        a.Rows.Put("r1", """{"v":1}""");
        a.Coordinator.SyncNow();
        await a.SettleAsync();
        b.Rows.BeforeApply = () => b.Hints.Changed("row", "r1");
        b.Time.Advance(SyncPlanner.RemoteInterval);
        await b.SettleAsync();

        a.Rows.Put("r1", """{"v":2}""");
        a.Coordinator.SyncNow();
        await a.SettleAsync();
        b.Time.Advance(SyncPlanner.ChangeDelay);
        await b.SettleAsync();

        Assert.Equal("""{"v":2}""", b.Rows.Items["r1"]);
    }

    [Fact]
    public async Task A_real_edit_after_the_apply_still_starts_a_changed_run()
    {
        var (_, a, b) = await PairAsync();
        await using var _a = a;
        await using var _b = b;

        b.Rows.Put("r2", """{"v":2}""");
        b.Hints.Changed("row", "r2");
        b.Time.Advance(SyncPlanner.ChangeDelay);
        await b.SettleAsync();
        a.Coordinator.SyncNow();
        await a.SettleAsync();

        Assert.Equal("""{"v":2}""", a.Rows.Items["r2"]);
    }

    [Theory]
    [InlineData(SyncTrigger.Manual, false)]
    [InlineData(SyncTrigger.Start, false)]
    [InlineData(SyncTrigger.SlowTimer, false)]
    [InlineData(SyncTrigger.Reconcile, false)]
    [InlineData(SyncTrigger.Focus, false)]
    [InlineData(SyncTrigger.RemoteTimer, true)]
    public void Only_the_remote_timer_may_end_at_the_check(SyncTrigger trigger, bool checks) =>
        Assert.Equal(checks, SyncCoordinator.UsesRemoteCheck(trigger));

    [Fact]
    public async Task A_manual_sync_and_the_slow_timer_run_whole_with_nothing_new()
    {
        var (_, a, b) = await PairAsync();
        await using var _a = a;
        await using var _b = b;
        var reads = HeaderReads(b);

        b.Coordinator.SyncNow();
        await b.SettleAsync();
        Assert.Equal(reads + 1, HeaderReads(b));

        b.Time.Advance(SyncPlanner.FullInterval);
        await b.SettleAsync();
        Assert.True(HeaderReads(b) >= reads + 2);
    }

    [Fact]
    public async Task Quiet_checks_still_keep_the_saved_time_of_success_current()
    {
        var (_, a, b) = await PairAsync();
        await using var _a = a;
        await using var _b = b;
        var start = b.Time.GetUtcNow();

        for (var i = 0; i < 24; i++)
        {
            b.Time.Advance(SyncPlanner.RemoteInterval);
            await b.SettleAsync();
        }

        Assert.True(b.Config.LastSuccessAt >= start + TimeSpan.FromMinutes(10));
    }
}
