using Mnemo.Sync.Engine;
using Xunit;

namespace Mnemo.Sync.Tests;

public sealed class SyncScanTests
{
    /// <summary>A device that has synced once. It is no longer joining and uses the scan it is given.</summary>
    private static async Task<SyncDevice> SyncedAsync(string id, FakeSyncStore remote, ManualTimeProvider time)
    {
        var device = new SyncDevice(id, remote, time);
        device.Rows.Put("seed-" + id, "{\"n\":0}");
        await device.RunAsync();
        return device;
    }

    [Fact]
    public async Task A_hinted_run_reads_only_the_hinted_kind()
    {
        var a = await SyncedAsync("a", new FakeSyncStore(), new ManualTimeProvider());
        a.Rows.Put("r1", "{\"n\":1}");
        a.Docs.Put("d1", "{\"blocks\":[]}");

        a.Scan = SyncScan.Hinted(new Dictionary<string, IReadOnlySet<string>?> { ["row"] = null });
        var hinted = await a.RunAsync();

        Assert.Equal(1, hinted.Emitted);

        a.Scan = SyncScan.Full;
        Assert.Equal(1, (await a.RunAsync()).Emitted);
    }

    [Fact]
    public async Task A_run_without_a_scan_still_pulls_and_applies_remote_changes_but_misses_local_edits()
    {
        var remote = new FakeSyncStore();
        var time = new ManualTimeProvider();
        var a = await SyncedAsync("a", remote, time);
        var b = await SyncedAsync("b", remote, time);
        a.Rows.Put("r1", "{\"n\":1}");
        await a.RunAsync();
        b.Rows.Put("local", "{\"n\":9}");

        b.Scan = SyncScan.None;
        var result = await b.RunAsync();

        Assert.Equal(0, result.Emitted);
        Assert.Equal(1, result.Applied);
        Assert.True(b.Rows.Items.ContainsKey("r1"));

        b.Scan = SyncScan.Full;
        Assert.Equal(1, (await b.RunAsync()).Emitted);
    }

    [Fact]
    public async Task A_kind_that_is_not_scanned_is_not_reported_as_deleted()
    {
        var a = await SyncedAsync("a", new FakeSyncStore(), new ManualTimeProvider());
        a.Rows.Put("r1", "{\"n\":1}");
        await a.RunAsync();
        a.Rows.Remove("r1");

        a.Scan = SyncScan.Hinted(new Dictionary<string, IReadOnlySet<string>?> { ["doc"] = null });
        Assert.Equal(0, (await a.RunAsync()).Emitted);

        a.Scan = SyncScan.Full;
        Assert.Equal(1, (await a.RunAsync()).Emitted);
    }

    [Fact]
    public async Task A_device_that_is_joining_scans_everything_whatever_it_was_asked()
    {
        var a = new SyncDevice("a", new FakeSyncStore(), new ManualTimeProvider());
        a.Rows.Put("r1", "{\"n\":1}");
        a.Docs.Put("d1", "{\"blocks\":[]}");

        a.Scan = SyncScan.None;
        var first = await a.RunAsync();

        Assert.Equal(2, first.Emitted);
    }

    [Fact]
    public void The_start_a_manual_sync_and_the_slow_timer_scan_everything_and_clear_the_hints()
    {
        var hints = new SyncHints();
        var planner = new SyncPlanner(hints);
        foreach (var trigger in new[] { SyncTrigger.Start, SyncTrigger.Manual, SyncTrigger.SlowTimer })
        {
            hints.Changed("row");
            Assert.Equal(SyncScanMode.Full, planner.Plan(trigger).Mode);
            Assert.False(hints.Any);
        }
    }

    [Fact]
    public void Other_triggers_scan_the_hinted_kinds_or_nothing()
    {
        var hints = new SyncHints();
        var planner = new SyncPlanner(hints);
        foreach (var trigger in new[] { SyncTrigger.Focus, SyncTrigger.Network, SyncTrigger.Changed })
        {
            Assert.Equal(SyncScanMode.None, planner.Plan(trigger).Mode);
            hints.Changed("row");
            hints.Changed("doc");
            hints.Changed("row");

            var plan = planner.Plan(trigger);

            Assert.Equal(SyncScanMode.Hinted, plan.Mode);
            Assert.Equal(new[] { "doc", "row" }, plan.Kinds!.Order(StringComparer.Ordinal));
            Assert.True(plan.Includes("row"));
            Assert.False(plan.Includes("note"));
        }
    }

    [Fact]
    public void The_remote_timer_reads_nothing_local_and_keeps_the_hints()
    {
        var hints = new SyncHints();
        var planner = new SyncPlanner(hints);
        hints.Changed("row", "r1");

        Assert.Equal(SyncScanMode.None, planner.Plan(SyncTrigger.RemoteTimer).Mode);

        Assert.True(hints.Any);
        Assert.Equal(new[] { "r1" }, planner.Plan(SyncTrigger.Changed).IdsFor("row"));
    }

    [Fact]
    public async Task A_failed_run_gives_its_hints_back_so_the_edits_are_found_later()
    {
        var a = await SyncedAsync("a", new FakeSyncStore(), new ManualTimeProvider());
        var hints = new SyncHints();
        var planner = new SyncPlanner(hints);
        hints.Changed("row");
        a.Transport.FailEverything = true;

        await Assert.ThrowsAnyAsync<Exception>(() => planner.RunAsync(a.Engine(), SyncTrigger.Changed, default));

        Assert.True(hints.Any);
        Assert.Equal(SyncScanMode.Hinted, planner.Plan(SyncTrigger.Changed).Mode);
    }

    [Fact]
    public async Task The_planner_runs_the_engine_with_the_plan()
    {
        var a = await SyncedAsync("a", new FakeSyncStore(), new ManualTimeProvider());
        a.Rows.Put("r1", "{\"n\":1}");
        var hints = new SyncHints();
        var planner = new SyncPlanner(hints);

        Assert.Equal(0, (await planner.RunAsync(a.Engine(), SyncTrigger.RemoteTimer, default)).Emitted);

        hints.Changed("row");
        Assert.Equal(1, (await planner.RunAsync(a.Engine(), SyncTrigger.Changed, default)).Emitted);
    }
}
