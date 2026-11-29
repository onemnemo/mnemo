using System.Net;
using System.Net.Sockets;

namespace Mnemo.Host.Startup;

// Browsers partition storage by origin so the port is fixed. It sits below 32768 to stay outside the OS outbound ranges.
public static class LoopbackPort
{
    public const int Preferred = 27210;

    // Walking further would hide a real problem behind a launch that looks reset.
    public const int CandidateCount = 8;

    public static IReadOnlyList<int> Candidates { get; } = [.. Enumerable.Range(Preferred, CandidateCount)];

    // The socket stays bound until disposed so a second instance cannot claim the port during startup.
    public sealed class Reservation : IDisposable
    {
        private Socket? _socket;

        internal Reservation(int port, Socket socket)
        {
            Port = port;
            _socket = socket;
        }

        public int Port { get; }

        // Safe to call more than once so a caller can hand the port over and still use using.
        public void Dispose()
        {
            var socket = Interlocked.Exchange(ref _socket, null);
            socket?.Dispose();
        }
    }

    public static Reservation Reserve() => Reserve(Candidates);

    // A second instance steps to the next port during startup.
    public static Reservation Reserve(IReadOnlyList<int> candidates)
    {
        ArgumentNullException.ThrowIfNull(candidates);

        Socket? held = null;
        var refusal = SocketError.Success;

        try
        {
            var port = Resolve(candidates, candidate =>
            {
                held = TryListen(candidate, out var failure);
                if (held is null && failure != SocketError.AddressAlreadyInUse)
                    refusal = failure;

                return held is not null;
            });

            return new Reservation(port, held!);
        }
        catch (InvalidOperationException ex) when (refusal != SocketError.Success)
        {
            // Windows refuses ports reserved by Hyper-V or Docker with access denied rather than in use.
            throw new InvalidOperationException($"{ex.Message} The last refusal was {refusal}.", ex);
        }
        catch
        {
            held?.Dispose();
            throw;
        }
    }

    public static int Resolve(Func<int, bool> isAvailable) => Resolve(Candidates, isAvailable);

    // Fixed order keeps the origin stable. Startup fails rather than using an ephemeral port.
    public static int Resolve(IReadOnlyList<int> candidates, Func<int, bool> isAvailable)
    {
        ArgumentNullException.ThrowIfNull(candidates);
        ArgumentNullException.ThrowIfNull(isAvailable);

        if (candidates.Count == 0)
            throw new ArgumentException("At least one candidate port is required.", nameof(candidates));

        foreach (var port in candidates)
        {
            if (isAvailable(port))
                return port;
        }

        throw new InvalidOperationException(
            $"No free loopback port between {candidates[0]} and {candidates[^1]}. "
            + "Another Mnemo instance is probably still running; close it and try again.");
    }

    // Listens rather than only binds since SO_REUSEADDR lets a second bind succeed on a bound socket.
    private static Socket? TryListen(int port, out SocketError failure)
    {
        var socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
        try
        {
            socket.Bind(new IPEndPoint(IPAddress.Loopback, port));
            socket.Listen(1);
            failure = SocketError.Success;
            return socket;
        }
        catch (SocketException ex)
        {
            socket.Dispose();
            failure = ex.SocketErrorCode;
            return null;
        }
        catch
        {
            socket.Dispose();
            throw;
        }
    }
}
