using Mnemo.Host.Sync;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;
using Mnemo.Sync;
using Mnemo.Sync.Engine;
using Mnemo.Sync.Tests;

namespace Mnemo.Host.Tests.Sync;

/// <summary>Background checks that find nothing stay hidden and cost no whole run.</summary>
public sealed class SyncQuietRunTests
{
    private static int SyncingShown(SyncRig rig) =>
        rig.Events.Events.Count(e => e.Type == SyncCoordinator.StatusEvent && e.Data is SyncStatusDto { State: SyncWire.Syncing });

    /// <summary>Every whole run that ends logs one line with its time and counts.</summary>
    private static int WholeRuns(SyncRig rig) =>
        rig.Logger.Lines.Count(l => l.StartsWith("Sync run ", StringComparison.Ordinal) && l.Contains(" took ", StringComparison.Ordinal));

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
        var reads = WholeRuns(b);
        b.Time.Advance(SyncPlanner.RemoteInterval);
        await b.SettleAsync();
        var lists = remote.ListCalls;

        b.Time.Advance(SyncPlanner.RemoteInterval);
        await b.SettleAsync();
        Assert.Equal(0, SyncingShown(b));
        Assert.Equal(reads, WholeRuns(b));
        Assert.Equal(lists + 2, remote.ListCalls);
        Assert.Equal(SyncWire.Idle, b.Coordinator.GetStatus().State);

        a.Rows.Put("r1", """{"v":1}""");
        a.Coordinator.SyncNow();
        await a.SettleAsync();
        b.Time.Advance(SyncPlanner.RemoteInterval);
        await b.SettleAsync();

        Assert.Equal("""{"v":1}""", b.Rows.Items["r1"]);
        Assert.True(SyncingShown(b) >= 1);
        Assert.Equal(reads + 1, WholeRuns(b));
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
        var reads = WholeRuns(b);
        b.Events.Events.Clear();

        b.Time.Advance(SyncPlanner.ChangeDelay);
        await b.SettleAsync();

        Assert.Equal(reads, WholeRuns(b));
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

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Views_are_told_what_a_run_applied_before_it_failed_or_was_cancelled(bool fail)
    {
        var remote = new FakeSyncStore();
        var transport = new FakeSyncTransport(remote);
        await using var a = new SyncRig(remote);
        await using var b = new SyncRig(remote, transport: transport);
        await a.CreateAsync();
        await b.JoinAsync();
        a.Rows.Put("r1", """{"v":1}""");
        a.Coordinator.SyncNow();
        await a.SettleAsync();
        b.Events.Events.Clear();

        Task? command = null;
        if (fail)
        {
            b.Rows.Put("r2", """{"v":2}""");
            transport.FailPuts = SyncTransportFailure.Transient;
        }
        else
        {
            b.Rows.BeforeApply = () => command = b.Coordinator.SetPausedAsync(true);
        }
        b.Coordinator.SyncNow();
        var status = await b.WaitForAsync(s => s.State == SyncWire.Retrying || s.UserPaused);
        await b.SettleAsync();
        if (command is not null)
            await command;

        Assert.Equal(fail, status.State == SyncWire.Retrying);
        var applied = b.Events.Of<SyncAppliedDto>(SyncCoordinator.AppliedEvent);
        Assert.Equal(["r1"], applied[0].Ids["row"]);
        Assert.True(b.Rows.Items.ContainsKey("r1"));
    }

    [Fact]
    public async Task A_record_that_cannot_be_applied_is_named_in_the_log()
    {
        var (_, a, b) = await PairAsync();
        await using var _a = a;
        await using var _b = b;
        a.Rows.Put("r1", """{"v":1}""");
        a.Coordinator.SyncNow();
        await a.SettleAsync();
        b.Rows.FailApplyFor = "r1";

        b.Coordinator.SyncNow();
        await b.SettleAsync();

        Assert.Contains(b.Logger.Lines, l => l.Contains("failed 1, pending 1", StringComparison.Ordinal));
        Assert.Contains(b.Logger.Lines, l => l.Contains("row r1 (InvalidOperationException)", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_card_that_waits_for_its_deck_does_not_start_another_run()
    {
        var remote = new FakeSyncStore();
        var cards = new MemoryAdapter(FlashcardSyncKinds.Card, 35);
        await using var a = new SyncRig(remote, extra: cards);
        var hints = new SyncHints();
        var folder = Directory.CreateTempSubdirectory("mnemo-sync-cards-");
        try
        {
            var logger = new SilentLogger();
            await using var store = new FlashcardStore(logger, Path.Combine(folder.FullName, "mnemo.db"), hints: hints);
            var card = FlashcardSyncAdapters.Create(store, null!).Single(x => x.Kind == FlashcardSyncKinds.Card);
            await using var b = new SyncRig(remote, extra: card, hints: hints);
            await a.CreateAsync();
            await b.JoinAsync();
            cards.Put("card-1", """{"deckId":"deck-1","id":"card-1"}""");
            a.Coordinator.SyncNow();
            await a.SettleAsync();

            b.Coordinator.SyncNow();
            await b.SettleAsync();
            Assert.Equal(1, b.Config.LastRun!.Pending);
            var runs = WholeRuns(b);
            for (var i = 0; i < 4; i++)
            {
                b.Time.Advance(SyncPlanner.ChangeDelay);
                await b.SettleAsync();
            }

            Assert.Equal(runs, WholeRuns(b));
        }
        finally
        {
            var path = Path.Combine(folder.FullName, "mnemo.db");
            using (var pooled = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={path}"))
                Microsoft.Data.Sqlite.SqliteConnection.ClearPool(pooled);
            folder.Delete(recursive: true);
        }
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
        var reads = WholeRuns(b);

        b.Coordinator.SyncNow();
        await b.SettleAsync();
        Assert.Equal(reads + 1, WholeRuns(b));

        b.Time.Advance(SyncPlanner.FullInterval);
        await b.SettleAsync();
        Assert.True(WholeRuns(b) >= reads + 2);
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
