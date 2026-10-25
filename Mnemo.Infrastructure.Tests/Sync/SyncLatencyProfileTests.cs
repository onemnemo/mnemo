using System.Diagnostics;
using System.Globalization;
using Mnemo.Infrastructure.Services.Sync.Crypto;
using Mnemo.Infrastructure.Services.Sync.Engine;
using Mnemo.Infrastructure.Services.Sync.State;
using Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;
using Xunit.Abstractions;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>
/// Two devices on the stand-in Drive with a real delay on every request, run the way the host runs
/// them: the library resumed from the kept ring and the state in SQLite each run. Fixed waits run on
/// the test clock, so they are counted, not slept. Runs only when SYNC_BENCH=1.
/// </summary>
public sealed class SyncLatencyProfileTests : IDisposable
{
    private static readonly TimeSpan RoundTrip = TimeSpan.FromMilliseconds(
        int.TryParse(Environment.GetEnvironmentVariable("SYNC_BENCH_LATENCY_MS"), CultureInfo.InvariantCulture, out var ms) && ms > 0 ? ms : 120);

    private readonly ITestOutputHelper _output;
    private readonly string _root = Path.Combine(Path.GetTempPath(), "mnemo-sync-profile-" + Guid.NewGuid().ToString("N"));

    public SyncLatencyProfileTests(ITestOutputHelper output)
    {
        _output = output;
        Directory.CreateDirectory(_root);
    }

    public void Dispose()
    {
        try
        {
            Directory.Delete(_root, recursive: true);
        }
        catch (IOException)
        {
            // A state file the pool still holds is left for the temp folder cleanup.
        }
    }

    private sealed class Device
    {
        private readonly ManualTimeProvider _time;
        private readonly string _id;
        private string? _ring;
        private SyncRemoteBaseline? _baseline;

        public Device(string id, FakeDriveHandler drive, ManualTimeProvider time, string root)
        {
            _id = id;
            _time = time;
            Transport = new GoogleDriveTransport(
                new HttpClient(drive),
                new FakeTokenSource(),
                time,
                (wait, _) =>
                {
                    time.Advance(wait);
                    return Task.CompletedTask;
                },
                new MemorySyncCacheStore());
            StatePath = Path.Combine(root, id + ".db");
        }

        public GoogleDriveTransport Transport { get; }

        public string StatePath { get; }

        public MemoryAdapter Notes { get; } = new("note", 0);

        public async Task LinkAsync()
        {
            var session = await LibraryTestKit.OpenOrCreateAsync(Transport, SyncDevice.Passphrase, 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
            _ring = session.ExportRing();
        }

        /// <summary>Runs as the host does. A remote check that finds nothing new returns null.</summary>
        public async Task<SyncRunResult?> RunAsync(SyncScan scan, bool remoteCheck)
        {
            var store = new SqliteSyncStateStore(StatePath);
            if (remoteCheck && !await SyncRemoteCheck.NeedsRunAsync(Transport, store, _time, _baseline, default))
                return null;
            await store.ReadLinkAsync(default);
            var session = await LibrarySession.ResumeAsync(Transport, _ring!, 0, default);
            var result = await new SyncEngine(Transport, session, new[] { Notes }, store, _time, _id).SyncOnceAsync(default, scan: scan);
            _baseline = await SyncRemoteCheck.BaselineAsync(store, session.Header, default);
            return result;
        }
    }

    private sealed record Measured(string Label, int Requests, long WallMs, double VirtualWaitMs, SyncTally Usage, SyncRunResult? Result);

    private async Task<Measured> MeasureAsync(string label, FakeDriveHandler drive, Device device, SyncScan scan, bool remoteCheck = false)
    {
        device.Transport.TakeUsage();
        var before = drive.Requests.Count;
        var watch = Stopwatch.StartNew();
        var result = await device.RunAsync(scan, remoteCheck);
        watch.Stop();
        var usage = device.Transport.TakeUsage();
        return new Measured(label, drive.Requests.Count - before, watch.ElapsedMilliseconds, usage.TimeStarting("wait.").TotalMilliseconds, usage, result);
    }

    private void Report(Measured m)
    {
        var line = string.Create(
            CultureInfo.InvariantCulture,
            $"{m.Label}: {m.Requests} requests, {m.WallMs} ms wall, fixed waits {m.VirtualWaitMs:0} ms virtual. {(m.Result is { } r ? $"emitted {r.Emitted} fetched {r.Fetched} applied {r.Applied}" : "check found nothing")}. Drive: {m.Usage}. Steps: {m.Result?.Profile.ToString() ?? "none"}");
        _output.WriteLine(line);
        if (Environment.GetEnvironmentVariable("SYNC_BENCH_OUT") is { Length: > 0 } path)
            File.AppendAllText(path, line + Environment.NewLine);
    }

    private static string Doc(string text) => "{\"title\":\"" + text + "\"}";

    [BenchFact]
    public async Task First_sync_one_edit_and_an_idle_check_cost()
    {
        var time = new ManualTimeProvider();
        var drive = new FakeDriveHandler { Latency = RoundTrip, OnLatency = time.Advance };
        var a = new Device("a", drive, time, _root);
        var b = new Device("b", drive, time, _root);
        for (var i = 0; i < 20; i++)
            a.Notes.Put("n" + i, Doc("note " + i));
        await a.LinkAsync();
        await b.LinkAsync();

        var firstA = await MeasureAsync("first sync, pusher", drive, a, SyncScan.Full);
        Assert.Equal(20, firstA.Result!.Emitted);
        Report(firstA);
        time.Advance(TimeSpan.FromSeconds(5));
        var firstB = await MeasureAsync("first sync, joiner", drive, b, SyncScan.Full);
        Assert.Equal(20, b.Notes.Items.Count);
        Report(firstB);

        time.Advance(TimeSpan.FromMinutes(1));
        a.Notes.Put("n3", Doc("note 3 edited"));
        var push = await MeasureAsync("edit, pusher (hinted)", drive, a, SyncScan.Hinted(new Dictionary<string, IReadOnlySet<string>?> { ["note"] = new HashSet<string> { "n3" } }));
        Assert.Equal(1, push.Result!.Emitted);
        Report(push);
        time.Advance(TimeSpan.FromSeconds(5));
        var pull = await MeasureAsync("edit, puller (remote timer)", drive, b, SyncScan.None, remoteCheck: true);
        Assert.Equal(1, pull.Result!.Applied);
        Assert.Equal(a.Notes.Items["n3"], b.Notes.Items["n3"]);
        Report(pull);

        time.Advance(TimeSpan.FromMinutes(5));
        var idle = await MeasureAsync("idle remote timer", drive, b, SyncScan.None, remoteCheck: true);
        Assert.Null(idle.Result);
        Report(idle);
        var idleRun = await MeasureAsync("idle remote run without the check", drive, b, SyncScan.None);
        Assert.Equal(0, idleRun.Result!.Fetched);
        Report(idleRun);
    }
}
