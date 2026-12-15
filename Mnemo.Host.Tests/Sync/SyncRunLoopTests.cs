using System.Collections.Concurrent;
using Mnemo.Host.Sync;
using Mnemo.Sync.Engine;

namespace Mnemo.Host.Tests.Sync;

public sealed class SyncRunLoopTests
{
    [Fact]
    public async Task Triggers_during_a_run_collapse_into_one_follow_up_with_the_strongest()
    {
        await using var rig = new LoopRig();
        rig.Host.Hold = new TaskCompletionSource();
        rig.Loop.Trigger(SyncTrigger.Changed);
        await rig.Host.Started.Reader.ReadAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(10));

        var noise = new[] { SyncTrigger.Focus, SyncTrigger.Changed, SyncTrigger.RemoteTimer, SyncTrigger.Network, SyncTrigger.SlowTimer };
        for (var i = 0; i < 20; i++)
            rig.Loop.Trigger(i == 13 ? SyncTrigger.Manual : noise[i % noise.Length]);
        rig.Host.Hold.SetResult();
        rig.Host.Hold = null;
        await rig.SettleAsync();

        Assert.Equal(new[] { SyncTrigger.Changed, SyncTrigger.Manual }, rig.Host.Runs);
    }

    [Fact]
    public async Task The_short_timer_reads_nothing_local_and_the_slow_one_reads_everything()
    {
        await using var rig = new LoopRig();

        rig.Time.Advance(rig.RemoteInterval);
        await rig.SettleAsync();
        rig.Time.Advance(SyncPlanner.FullInterval - rig.RemoteInterval);
        await rig.SettleAsync();

        Assert.Equal(SyncTrigger.RemoteTimer, rig.Host.Runs[0]);
        Assert.Equal(SyncTrigger.SlowTimer, rig.Host.Runs[^1]);
        var planner = new SyncPlanner(new SyncHints());
        Assert.Equal(SyncScanMode.None, planner.Plan(SyncTrigger.RemoteTimer).Mode);
        Assert.Equal(SyncScanMode.Full, planner.Plan(SyncTrigger.SlowTimer).Mode);
    }

    [Fact]
    public async Task A_showing_window_looks_for_remote_edits_every_few_seconds_and_a_hidden_one_does_not()
    {
        await using var rig = new LoopRig();

        rig.Loop.SetVisible("a", true);
        rig.Time.Advance(SyncPlanner.VisibleRemoteInterval);
        await rig.SettleAsync();
        Assert.Equal(new[] { SyncTrigger.RemoteTimer }, rig.Host.Runs);

        rig.Loop.SetVisible("a", false);
        rig.Time.Advance(SyncPlanner.VisibleRemoteInterval * 3);
        await rig.SettleAsync();
        Assert.Single(rig.Host.Runs);
    }

    [Fact]
    public async Task A_hidden_window_does_not_slow_down_one_that_shows()
    {
        await using var rig = new LoopRig();

        rig.Loop.SetVisible("shown", true);
        rig.Loop.SetVisible("hidden", false);
        rig.Time.Advance(SyncPlanner.VisibleRemoteInterval);
        await rig.SettleAsync();

        Assert.Equal(new[] { SyncTrigger.RemoteTimer }, rig.Host.Runs);
    }

    [Fact]
    public async Task A_window_that_stops_reporting_counts_as_hidden_after_the_lease()
    {
        await using var rig = new LoopRig();
        rig.Loop.SetVisible("closed", true);

        var steps = (int)(SyncRunLoop.WindowLease / SyncPlanner.VisibleRemoteInterval) + 2;
        for (var i = 0; i < steps; i++)
        {
            rig.Time.Advance(SyncPlanner.VisibleRemoteInterval);
            await rig.SettleAsync();
        }
        var leased = rig.Host.Runs.Count;
        for (var i = 0; i < 12; i++)
        {
            rig.Time.Advance(SyncPlanner.VisibleRemoteInterval);
            await rig.SettleAsync();
        }

        Assert.True(leased >= steps - 2);
        Assert.Equal(leased, rig.Host.Runs.Count);
    }

    [Fact]
    public async Task A_focus_nudge_right_after_a_run_is_dropped()
    {
        await using var rig = new LoopRig();
        rig.Loop.Trigger(SyncTrigger.Manual);
        await rig.SettleAsync();

        rig.Time.Advance(TimeSpan.FromSeconds(30));
        rig.Loop.Trigger(SyncTrigger.Focus);
        await rig.SettleAsync();
        rig.Time.Advance(TimeSpan.FromSeconds(31));
        rig.Loop.Trigger(SyncTrigger.Focus);
        await rig.SettleAsync();

        Assert.Equal(new[] { SyncTrigger.Manual, SyncTrigger.Focus }, rig.Host.Runs);
    }

    [Fact]
    public async Task Changes_wait_for_a_quiet_moment_but_never_longer_than_the_hold_limit()
    {
        await using var rig = new LoopRig();

        // Typing goes on a little past the hold limit. One run starts at the limit and one after the typing stops.
        var steps = (int)(SyncRunLoop.ChangeHoldLimit.TotalSeconds / 2) + 2;
        for (var i = 0; i < steps; i++)
        {
            rig.Loop.Changed();
            rig.Time.Advance(TimeSpan.FromSeconds(2));
        }
        await rig.SettleAsync();
        var held = rig.Host.Runs.Count;
        rig.Time.Advance(SyncPlanner.ChangeDelay);
        await rig.SettleAsync();

        Assert.Equal(1, held);
        Assert.Equal(new[] { SyncTrigger.Changed, SyncTrigger.Changed }, rig.Host.Runs);
    }

    [Fact]
    public async Task Failures_back_off_a_manual_sync_skips_the_wait_and_a_success_resets_it()
    {
        await using var rig = new LoopRig();
        rig.Host.Outcomes.Enqueue(SyncRunOutcome.Failed);
        rig.Loop.Trigger(SyncTrigger.Changed);
        await rig.SettleAsync();
        var firstRetry = rig.Loop.NextRetryAt;

        rig.Loop.Trigger(SyncTrigger.Changed);
        await rig.SettleAsync();
        var runsWhileWaiting = rig.Host.Runs.Count;
        rig.Host.Outcomes.Enqueue(SyncRunOutcome.Failed);
        rig.Time.Advance(TimeSpan.FromSeconds(30));
        await rig.SettleAsync();
        var secondRetry = rig.Loop.NextRetryAt;

        rig.Loop.Trigger(SyncTrigger.Manual);
        await rig.SettleAsync();

        Assert.Equal(rig.Start + TimeSpan.FromSeconds(30), firstRetry);
        Assert.Equal(1, runsWhileWaiting);
        Assert.Equal(rig.Start + TimeSpan.FromSeconds(30) + TimeSpan.FromMinutes(1), secondRetry);
        Assert.Equal(3, rig.Host.Runs.Count);
        Assert.Null(rig.Loop.NextRetryAt);
        Assert.Null(rig.Host.Settled[^1]);
    }

    [Fact]
    public async Task A_wait_the_cloud_asked_for_is_kept()
    {
        await using var rig = new LoopRig();
        rig.Host.Outcomes.Enqueue(SyncRunOutcome.Failed);
        rig.Host.RetryAfter = TimeSpan.FromMinutes(10);

        rig.Loop.Trigger(SyncTrigger.Manual);
        await rig.SettleAsync();

        Assert.Equal(rig.Start + TimeSpan.FromMinutes(10), rig.Loop.NextRetryAt);
    }

    [Fact]
    public async Task A_command_runs_after_the_run_it_cancelled_and_that_run_comes_back()
    {
        await using var rig = new LoopRig();
        rig.Host.Hold = new TaskCompletionSource();
        rig.Loop.Trigger(SyncTrigger.SlowTimer);
        await rig.Host.Started.Reader.ReadAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(10));
        rig.Host.Hold = null;

        var order = await rig.Loop.PostAsync(_ => Task.FromResult(rig.Host.Cancelled)).WaitAsync(TimeSpan.FromSeconds(10));
        await rig.SettleAsync();

        Assert.Equal(1, order);
        Assert.Equal(new[] { SyncTrigger.SlowTimer, SyncTrigger.SlowTimer }, rig.Host.Runs);
    }

    [Fact]
    public async Task Stopping_waits_for_the_run_to_end()
    {
        var rig = new LoopRig();
        rig.Host.Hold = new TaskCompletionSource();
        rig.Host.IgnoreCancel = TimeSpan.FromMilliseconds(200);
        rig.Loop.Trigger(SyncTrigger.Manual);
        await rig.Host.Started.Reader.ReadAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(10));

        await rig.Loop.StopAsync(default);

        Assert.True(rig.Host.Ended);
        await rig.DisposeAsync();
    }

    private sealed class LoopRig : IAsyncDisposable
    {
        /// <summary>Longer than any test here waits. The remote timer only fires in the test for it.</summary>
        public TimeSpan RemoteInterval { get; } = TimeSpan.FromMinutes(5);

        public LoopRig()
        {
            Start = Time.GetUtcNow();
            Loop = new SyncRunLoop(Host, Time, new SilentLogger(), new SyncBackoff(() => 0.5), RemoteInterval);
            Loop.Start();
        }

        public FakeTimeProvider Time { get; } = new();

        public FakeHost Host { get; } = new();

        public SyncRunLoop Loop { get; }

        public DateTimeOffset Start { get; }

        public async Task SettleAsync()
        {
            var quiet = 0;
            var until = DateTime.UtcNow.AddSeconds(10);
            while (quiet < 3 && DateTime.UtcNow < until)
            {
                quiet = Loop.IsQuiet ? quiet + 1 : 0;
                await Task.Delay(10);
            }
        }

        public ValueTask DisposeAsync() => Loop.DisposeAsync();
    }

    private sealed class FakeHost : ISyncRunHost
    {
        public ConcurrentQueue<SyncRunOutcome> Outcomes { get; } = new();

        public List<SyncTrigger> Runs { get; } = new();

        public List<DateTimeOffset?> Settled { get; } = new();

        public System.Threading.Channels.Channel<SyncTrigger> Started { get; } = System.Threading.Channels.Channel.CreateUnbounded<SyncTrigger>();

        public TaskCompletionSource? Hold { get; set; }

        public TimeSpan? RetryAfter { get; set; }

        public TimeSpan? IgnoreCancel { get; set; }

        public int Cancelled { get; private set; }

        public bool Ended { get; private set; }

        public bool Accepts(SyncTrigger trigger) => true;

        public async Task<(SyncRunOutcome Outcome, TimeSpan? RetryAfter)> RunAsync(SyncTrigger trigger, CancellationToken cancellationToken)
        {
            Runs.Add(trigger);
            Started.Writer.TryWrite(trigger);
            try
            {
                if (Hold is { } hold)
                {
                    if (IgnoreCancel is { } ignore)
                    {
                        await Task.Delay(ignore, CancellationToken.None);
                        Ended = true;
                        return (SyncRunOutcome.Cancelled, null);
                    }
                    await hold.Task.WaitAsync(cancellationToken);
                }
            }
            catch (OperationCanceledException)
            {
                Cancelled++;
                return (SyncRunOutcome.Cancelled, null);
            }
            return Outcomes.TryDequeue(out var outcome) ? (outcome, RetryAfter) : (SyncRunOutcome.Done, null);
        }

        public void RunSettled(DateTimeOffset? nextRetryAt) => Settled.Add(nextRetryAt);
    }
}
