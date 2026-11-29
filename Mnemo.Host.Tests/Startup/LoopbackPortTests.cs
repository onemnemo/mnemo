using System.Net;
using System.Net.Sockets;
using Mnemo.Host;
using Mnemo.Host.Startup;

namespace Mnemo.Host.Tests.Startup;

public sealed class LoopbackPortTests
{
    private static readonly int[] TestCandidates = [29470, 29471, 29472];

    [Fact]
    public void AFreeMachineGetsThePreferredPort()
    {
        var port = LoopbackPort.Resolve(_ => true);

        Assert.Equal(LoopbackPort.Preferred, port);
    }

    [Fact]
    public void TheSameMachineStateResolvesTheSamePortEveryLaunch()
    {
        bool IsAvailable(int port) => port != LoopbackPort.Preferred;

        Assert.Equal(LoopbackPort.Resolve(IsAvailable), LoopbackPort.Resolve(IsAvailable));
    }

    [Fact]
    public void APortSomethingElseOwnsIsSteppedOver()
    {
        var port = LoopbackPort.Resolve(candidate => candidate != LoopbackPort.Preferred);

        Assert.Equal(LoopbackPort.Preferred + 1, port);
    }

    [Fact]
    public void ARunOfTakenPortsResolvesToTheFirstOneAfterIt()
    {
        var taken = new[] { LoopbackPort.Preferred, LoopbackPort.Preferred + 1, LoopbackPort.Preferred + 2 };

        var port = LoopbackPort.Resolve(candidate => !taken.Contains(candidate));

        Assert.Equal(LoopbackPort.Preferred + 3, port);
    }

    [Fact]
    public void EveryCandidateTakenFailsStartupInsteadOfPickingAnEphemeralPort()
    {
        var error = Assert.Throws<InvalidOperationException>(() => LoopbackPort.Resolve(_ => false));

        Assert.Contains(LoopbackPort.Preferred.ToString(), error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void EveryCandidateIsProbedBeforeGivingUp()
    {
        var probed = new List<int>();

        Assert.Throws<InvalidOperationException>(() => LoopbackPort.Resolve(port =>
        {
            probed.Add(port);
            return false;
        }));

        Assert.Equal(LoopbackPort.Candidates, probed);
    }

    [Fact]
    public void TheCandidatesStayClearOfTheRangeTheOsHandsOutForOutboundConnections()
    {
        Assert.All(LoopbackPort.Candidates, port => Assert.InRange(port, 1024, 32767));
    }

    [Fact]
    public void TheDevPortIsNotOneOfThem()
    {
        Assert.DoesNotContain(HostOptions.DefaultDevApiPort, LoopbackPort.Candidates);
    }

    [Fact]
    public void AReservationKeepsThePortUntilItIsDisposed()
    {
        var reservation = LoopbackPort.Reserve(TestCandidates);

        Assert.Throws<SocketException>(() => Listen(reservation.Port).Dispose());

        reservation.Dispose();

        Listen(reservation.Port).Dispose();
    }

    [Fact]
    public void ASecondReservationStepsToTheNextCandidate()
    {
        using var first = LoopbackPort.Reserve(TestCandidates);
        using var second = LoopbackPort.Reserve(TestCandidates);

        Assert.Equal(TestCandidates[0], first.Port);
        Assert.Equal(TestCandidates[1], second.Port);
    }

    [Fact]
    public void DisposingAReservationTwiceIsHarmless()
    {
        var reservation = LoopbackPort.Reserve(TestCandidates);

        reservation.Dispose();
        reservation.Dispose();

        Listen(reservation.Port).Dispose();
    }

    [Fact]
    public void EveryCandidateHeldByARealSocketFailsWithTheLadderMessage()
    {
        var held = TestCandidates.Select(Listen).ToList();
        try
        {
            var error = Assert.Throws<InvalidOperationException>(() => LoopbackPort.Reserve(TestCandidates));

            Assert.Contains(TestCandidates[0].ToString(), error.Message, StringComparison.Ordinal);
            Assert.Contains(TestCandidates[^1].ToString(), error.Message, StringComparison.Ordinal);
        }
        finally
        {
            foreach (var socket in held)
                socket.Dispose();
        }
    }

    private static Socket Listen(int port)
    {
        var socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
        try
        {
            socket.Bind(new IPEndPoint(IPAddress.Loopback, port));
            socket.Listen(1);
            return socket;
        }
        catch
        {
            socket.Dispose();
            throw;
        }
    }
}
