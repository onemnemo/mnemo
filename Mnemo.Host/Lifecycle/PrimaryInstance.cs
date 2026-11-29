using System.Diagnostics;
using System.Globalization;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Text;
using Mnemo.Core.Services;

namespace Mnemo.Host.Lifecycle;

public sealed record InstanceClaim(PrimaryInstance? Primary, bool Activated);

// Keyed on data root and role so a dev host runs beside the installed app.
public sealed class PrimaryInstance : IDisposable
{
    public const string AppRole = "app";
    public const string DevRole = "dev";

    private const string LogCategory = "Instance";
    private const string Greeting = "mnemo";
    private const string ActivateRequest = "activate";
    private const string Accepted = "ok";
    private const string Declined = "closing";

    private static readonly TimeSpan AnswerTimeout = TimeSpan.FromSeconds(1);
    private static readonly TimeSpan ExchangeTimeout = TimeSpan.FromSeconds(2);
    private static readonly TimeSpan RetryDelay = TimeSpan.FromMilliseconds(250);
    private static readonly TimeSpan MaxListenBackoff = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan DisposeWait = TimeSpan.FromSeconds(1);
    private static readonly UTF8Encoding Utf8 = new(encoderShouldEmitUTF8Identifier: false);

    private readonly FileStream _claim;
    private readonly string _endpoint;
    private CancellationTokenSource? _stop;
    private Task? _serving;

    private PrimaryInstance(FileStream claim, string endpoint)
    {
        _claim = claim;
        _endpoint = endpoint;
    }

    public static PrimaryInstance? TryClaim(string dataRoot, string role)
    {
        var directory = Path.Combine(dataRoot, "locks");
        Directory.CreateDirectory(directory);

        // Never delete it so two launches cannot both claim the profile.
        var path = Path.Combine(directory, $"primary-{role}.lock");
        try
        {
            var handle = new FileStream(path, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
            return new PrimaryInstance(handle, EndpointName(dataRoot, role));
        }
        catch (IOException ex) when (ex is not FileNotFoundException and not DirectoryNotFoundException)
        {
            // On Windows a sharing violation means another live host holds the endpoint.
            return null;
        }
    }

    // An onActivate that returns false makes the launch wait for the claim instead of handing over.
    public void Listen(Func<bool> onActivate, ILoggerService logger)
    {
        if (_serving is not null)
            throw new InvalidOperationException("This instance is already listening.");

        if (!OperatingSystem.IsWindows())
        {
            // The claim is held so a socket file here is left over from a crash.
            try
            {
                File.Delete(_endpoint);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                logger.Warning(LogCategory, $"Could not clear the leftover launch endpoint {_endpoint}: {ex.Message}");
            }
        }

        _stop = new CancellationTokenSource();
        var stop = _stop.Token;
        _serving = Task.Run(() => ServeAsync(onActivate, logger, stop));
    }

    public async Task StopListeningAsync()
    {
        if (_stop is null || _serving is null)
            return;

        await _stop.CancelAsync().ConfigureAwait(false);
        await _serving.ConfigureAwait(false);
    }

    public static async Task<bool> TryActivateAsync(string dataRoot, string role, TimeSpan timeout)
    {
        using var deadline = new CancellationTokenSource(timeout);
        try
        {
            await using var pipe = new NamedPipeClientStream(".", EndpointName(dataRoot, role), PipeDirection.InOut,
                PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
            await pipe.ConnectAsync(deadline.Token).ConfigureAwait(false);

            using var reader = new StreamReader(pipe, Utf8, false, 256, leaveOpen: true);
            await using var writer = new StreamWriter(pipe, Utf8, 256, leaveOpen: true) { AutoFlush = true };

            var greeting = await reader.ReadLineAsync(deadline.Token).ConfigureAwait(false);
            if (!TryReadProcessId(greeting, out var processId))
                return false;

            // Windows only lets the foreground process grant focus so the right is passed on.
            if (OperatingSystem.IsWindows())
                AllowSetForegroundWindow(processId);

            await writer.WriteLineAsync(ActivateRequest.AsMemory(), deadline.Token).ConfigureAwait(false);
            return await reader.ReadLineAsync(deadline.Token).ConfigureAwait(false) == Accepted;
        }
        catch (Exception ex) when (ex is OperationCanceledException or IOException or TimeoutException or UnauthorizedAccessException)
        {
            return false;
        }
    }

    // A silent holder is usually a restart that has not released its claim yet.
    public static async Task<InstanceClaim> ClaimOrActivateAsync(string dataRoot, string role, TimeSpan patience, ILoggerService logger)
    {
        var waited = Stopwatch.StartNew();
        while (true)
        {
            var primary = TryClaim(dataRoot, role);
            if (primary is not null)
                return new InstanceClaim(primary, Activated: false);

            if (await TryActivateAsync(dataRoot, role, AnswerTimeout).ConfigureAwait(false))
            {
                logger.Info(LogCategory, $"Mnemo is already running on {dataRoot}; brought its window forward and exiting.");
                return new InstanceClaim(null, Activated: true);
            }

            if (waited.Elapsed >= patience)
            {
                logger.Warning(LogCategory,
                    $"Another Mnemo process holds {dataRoot} but did not answer within {patience.TotalSeconds:0.#}s; exiting instead of opening a second copy.");
                return new InstanceClaim(null, Activated: false);
            }

            await Task.Delay(RetryDelay).ConfigureAwait(false);
        }
    }

    // Waits briefly for the listener first since on Unix a late close would remove the next holder's socket.
    public void Dispose()
    {
        _stop?.Cancel();
        if (_serving is { } serving)
            SpinWait.SpinUntil(() => serving.IsCompleted, DisposeWait);
        _stop?.Dispose();
        _claim.Dispose();
    }

    private async Task ServeAsync(Func<bool> onActivate, ILoggerService logger, CancellationToken stop)
    {
        var backoff = TimeSpan.Zero;
        var exchangeFailing = false;
        NamedPipeServerStream? waiting = null;
        try
        {
            while (!stop.IsCancellationRequested)
            {
                NamedPipeServerStream? connected = null;
                try
                {
                    waiting ??= CreateServer();
                    await waiting.WaitForConnectionAsync(stop).ConfigureAwait(false);

                    // Create the next instance first since on Unix the endpoint closes with its last instance.
                    (connected, waiting) = (waiting, null);
                    waiting = CreateServer();
                    backoff = TimeSpan.Zero;
                }
                catch (OperationCanceledException) when (stop.IsCancellationRequested)
                {
                    return;
                }
                catch (Exception ex)
                {
                    connected?.Dispose();
                    waiting?.Dispose();
                    waiting = null;

                    // Logged once per run of failures since a broken endpoint fails every pass.
                    if (backoff == TimeSpan.Zero)
                        logger.Warning(LogCategory, $"A launch on this profile could not be answered: {ex.Message}");
                    backoff = NextBackoff(backoff);
                    try
                    {
                        await Task.Delay(backoff, stop).ConfigureAwait(false);
                    }
                    catch (OperationCanceledException)
                    {
                        return;
                    }
                    continue;
                }

                await using (connected)
                {
                    try
                    {
                        using var exchange = CancellationTokenSource.CreateLinkedTokenSource(stop);
                        exchange.CancelAfter(ExchangeTimeout);
                        await AnswerAsync(connected, onActivate, exchange.Token).ConfigureAwait(false);
                        exchangeFailing = false;
                    }
                    catch (OperationCanceledException) when (stop.IsCancellationRequested)
                    {
                        return;
                    }
                    catch (Exception ex)
                    {
                        // One failed launch does not mean the endpoint is broken.
                        if (!exchangeFailing)
                            logger.Warning(LogCategory, $"A launch on this profile failed partway through its answer: {ex.Message}");
                        exchangeFailing = true;
                    }
                }
            }
        }
        finally
        {
            waiting?.Dispose();
        }
    }

    // Two server instances are kept so one is always waiting for a launch.
    private NamedPipeServerStream CreateServer() =>
        new(_endpoint, PipeDirection.InOut, 2, PipeTransmissionMode.Byte, PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);

    private static async Task AnswerAsync(Stream pipe, Func<bool> onActivate, CancellationToken cancellationToken)
    {
        using var reader = new StreamReader(pipe, Utf8, false, 256, leaveOpen: true);
        await using var writer = new StreamWriter(pipe, Utf8, 256, leaveOpen: true) { AutoFlush = true };

        var greeting = string.Create(CultureInfo.InvariantCulture, $"{Greeting} {Environment.ProcessId}");
        await writer.WriteLineAsync(greeting.AsMemory(), cancellationToken).ConfigureAwait(false);
        if (await reader.ReadLineAsync(cancellationToken).ConfigureAwait(false) != ActivateRequest)
            return;

        var reply = onActivate() ? Accepted : Declined;
        await writer.WriteLineAsync(reply.AsMemory(), cancellationToken).ConfigureAwait(false);

        // Held open until the launch hangs up so the reply is read before the pipe closes.
        await reader.ReadLineAsync(cancellationToken).ConfigureAwait(false);
    }

    private static bool TryReadProcessId(string? greeting, out int processId)
    {
        processId = 0;
        var parts = greeting?.Split(' ');
        return parts is [Greeting, var id]
            && int.TryParse(id, NumberStyles.None, CultureInfo.InvariantCulture, out processId);
    }

    internal static TimeSpan NextBackoff(TimeSpan current) =>
        current == TimeSpan.Zero ? RetryDelay : TimeSpan.FromTicks(Math.Min(current.Ticks * 2, MaxListenBackoff.Ticks));

    // Outside Windows this is a socket path that is capped near 100 bytes.
    internal static string EndpointName(string dataRoot, string role)
    {
        var root = Path.TrimEndingDirectorySeparator(Path.GetFullPath(dataRoot));
        if (OperatingSystem.IsWindows())
            root = root.ToUpperInvariant();

        var hash = SHA256.HashData(Utf8.GetBytes($"{role}|{root}"));
        var name = $"mnemo-{Convert.ToHexStringLower(hash, 0, 8)}";
        if (OperatingSystem.IsWindows())
            return name;

        var directory = SocketDirectory(
            OperatingSystem.IsLinux() ? Environment.GetEnvironmentVariable("XDG_RUNTIME_DIR") : null,
            Path.GetTempPath());
        return Path.Combine(directory, name + ".sock");
    }

    // Prefers the runtime directory since Linux ages files out of the temp directory.
    internal static string SocketDirectory(string? runtimeDirectory, string tempDirectory) =>
        !string.IsNullOrWhiteSpace(runtimeDirectory) && Path.IsPathRooted(runtimeDirectory) && Directory.Exists(runtimeDirectory)
            ? runtimeDirectory
            : tempDirectory;

    [SupportedOSPlatform("windows")]
    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool AllowSetForegroundWindow(int processId);
}
