using System.Diagnostics;
using Mnemo.Host.Lifecycle;

namespace Mnemo.Host.Tests.Lifecycle;

public sealed class ShutdownGateTests
{
    private static readonly TimeSpan Instant = TimeSpan.FromMilliseconds(50);
    private static readonly TimeSpan Generous = TimeSpan.FromSeconds(5);

    [Fact]
    public void FirstCloseRequestClaimsTheDrain()
    {
        var gate = new ShutdownGate();
        Assert.True(gate.TryBeginDrain());
    }

    [Fact]
    public void LaterCloseRequestsAreNotHeld()
    {
        var gate = new ShutdownGate();
        gate.TryBeginDrain();

        Assert.False(gate.TryBeginDrain());
        Assert.False(gate.TryBeginDrain());
    }

    [Fact]
    public void ReportsADrainWithoutClaimingOne()
    {
        var gate = new ShutdownGate();
        Assert.False(gate.IsDraining);

        gate.TryBeginDrain();
        Assert.True(gate.IsDraining);

        gate.Reset();
        Assert.False(gate.IsDraining);
        Assert.True(gate.TryBeginDrain());
    }

    [Fact]
    public async Task WaitingEndsWhenTheClientReportsReady()
    {
        var gate = new ShutdownGate();
        var waiting = gate.WaitForVerdictAsync(Generous);

        gate.SignalReady();

        Assert.Equal(ShutdownVerdict.Ready, await waiting);
    }

    [Fact]
    public async Task WaitingEndsImmediatelyWhenTheClientAlreadyAnswered()
    {
        var gate = new ShutdownGate();
        gate.SignalReady();

        Assert.Equal(ShutdownVerdict.Ready, await gate.WaitForVerdictAsync(Generous));
    }

    [Fact]
    public async Task WaitingGivesUpWhenNobodyAnswers()
    {
        var gate = new ShutdownGate();
        var clock = Stopwatch.StartNew();

        Assert.Equal(ShutdownVerdict.TimedOut, await gate.WaitForVerdictAsync(Instant));
        Assert.True(clock.Elapsed < Generous, "the grace period bounds the wait");
    }

    [Fact]
    public async Task RepeatedReadyReportsAreHarmless()
    {
        var gate = new ShutdownGate();
        gate.SignalReady();
        gate.SignalReady();

        Assert.Equal(ShutdownVerdict.Ready, await gate.WaitForVerdictAsync(Generous));
    }

    [Fact]
    public async Task WaitingEndsWhenTheCallerCancels()
    {
        var gate = new ShutdownGate();
        using var cancellation = new CancellationTokenSource();
        var waiting = gate.WaitForVerdictAsync(Generous, cancellation.Token);

        await cancellation.CancelAsync();

        Assert.Equal(ShutdownVerdict.TimedOut, await waiting);
    }

    [Fact]
    public async Task DecliningKeepsTheWindowOpen()
    {
        var gate = new ShutdownGate();
        var waiting = gate.WaitForVerdictAsync(Generous);

        gate.SignalCancelled();

        Assert.Equal(ShutdownVerdict.Cancelled, await waiting);
    }

    [Fact]
    public async Task TheFirstAnswerIsTheOneThatCounts()
    {
        var gate = new ShutdownGate();
        gate.SignalCancelled();
        gate.SignalReady();

        Assert.Equal(ShutdownVerdict.Cancelled, await gate.WaitForVerdictAsync(Generous));
    }

    [Fact]
    public async Task HoldingStopsTheClock()
    {
        var gate = new ShutdownGate();
        gate.SignalHolding();

        var waiting = gate.WaitForVerdictAsync(Instant);
        await Task.Delay(Instant * 4);
        Assert.False(waiting.IsCompleted);

        gate.SignalReady();
        Assert.Equal(ShutdownVerdict.Ready, await waiting);
    }

    [Fact]
    public async Task AHoldWithoutAnAnswerStillLetsASecondPressThrough()
    {
        var gate = new ShutdownGate();
        gate.TryBeginDrain();
        gate.SignalHolding();

        var waiting = gate.WaitForVerdictAsync(Instant);
        await Task.Delay(Instant * 4);

        Assert.False(waiting.IsCompleted);
        Assert.False(gate.TryBeginDrain());
    }

    [Fact]
    public async Task ResetArmsTheGateForTheNextClose()
    {
        var gate = new ShutdownGate();
        gate.TryBeginDrain();
        gate.SignalCancelled();
        Assert.Equal(ShutdownVerdict.Cancelled, await gate.WaitForVerdictAsync(Generous));

        gate.Reset();

        Assert.True(gate.TryBeginDrain());
        var waiting = gate.WaitForVerdictAsync(Generous);
        gate.SignalReady();
        Assert.Equal(ShutdownVerdict.Ready, await waiting);
    }

    [Fact]
    public async Task ResetForgetsAnEarlierHold()
    {
        var gate = new ShutdownGate();
        gate.SignalHolding();
        gate.SignalCancelled();
        await gate.WaitForVerdictAsync(Generous);

        gate.Reset();

        Assert.Equal(ShutdownVerdict.TimedOut, await gate.WaitForVerdictAsync(Instant));
    }
}
