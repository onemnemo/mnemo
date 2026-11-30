using System.Collections.Concurrent;
using System.Diagnostics;
using System.Globalization;
using System.Text.Json.Nodes;
using Mnemo.Sync.Engine;
using Mnemo.Sync.Setup;
using Mnemo.Sync.State;
using Mnemo.Sync.Transports.GoogleDrive;
using Xunit.Abstractions;

namespace Mnemo.Sync.Tests;

/// <summary>
/// Many devices on the stand-in Drive at once, each with its own transport, key ring and state file,
/// paced the way the host paces a showing window: an edit goes up after the change delay and other
/// devices look every few seconds. Edits land on a few shared notes, so devices often write the same
/// note at the same time. Reports how long each edit took to reach every other device and checks that
/// every device ends with the same notes. Runs only when SYNC_BENCH=1.
/// </summary>
public sealed class SyncFleetBenchTests : IDisposable
{
    private static int Setting(string name, int fallback) =>
        int.TryParse(Environment.GetEnvironmentVariable(name), CultureInfo.InvariantCulture, out var value) && value > 0 ? value : fallback;

    private static readonly int Devices = Setting("SYNC_BENCH_DEVICES", 10);
    private static readonly int Edits = Setting("SYNC_BENCH_EDITS", 40);
    private static readonly TimeSpan EditGap = TimeSpan.FromMilliseconds(Setting("SYNC_BENCH_EDIT_GAP_MS", 700));
    private static readonly TimeSpan RoundTrip = TimeSpan.FromMilliseconds(Setting("SYNC_BENCH_LATENCY_MS", 150));
    private static readonly TimeSpan Poll = TimeSpan.FromMilliseconds(Setting("SYNC_BENCH_POLL_MS", (int)SyncPlanner.VisibleRemoteInterval.TotalMilliseconds));
    private static readonly TimeSpan Hold = TimeSpan.FromMilliseconds(Setting("SYNC_BENCH_HOLD_MS", (int)SyncPlanner.ChangeDelay.TotalMilliseconds));
    private const int SharedNotes = 4;

    private readonly ITestOutputHelper _output;
    private readonly string _root = Path.Combine(Path.GetTempPath(), "mnemo-sync-fleet-" + Guid.NewGuid().ToString("N"));

    public SyncFleetBenchTests(ITestOutputHelper output)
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

    private sealed class Secrets : ISecretStore
    {
        private readonly ConcurrentDictionary<string, string> _values = new(StringComparer.Ordinal);

        public Task<string?> GetAsync(string key, CancellationToken cancellationToken) =>
            Task.FromResult(_values.TryGetValue(key, out var value) ? value : null);

        public Task SetAsync(string key, string value, CancellationToken cancellationToken)
        {
            _values[key] = value;
            return Task.CompletedTask;
        }

        public Task DeleteAsync(string key, CancellationToken cancellationToken)
        {
            _values.TryRemove(key, out _);
            return Task.CompletedTask;
        }
    }

    private sealed record Edit(int Number, string Note, string Marker, long MadeAtMs);

    private sealed class Device
    {
        private readonly string _id;
        private readonly SyncLibraryLink _link;
        private readonly ConcurrentQueue<Edit> _inbox = new();
        private readonly HashSet<string> _dirty = new(StringComparer.Ordinal);
        private SyncRemoteBaseline? _baseline;
        private long _dirtySinceMs = -1;

        public Device(string id, FakeDriveHandler drive, string root)
        {
            _id = id;
            Transport = new GoogleDriveTransport(new HttpClient(drive, disposeHandler: false), new FakeTokenSource(), TimeProvider.System, Task.Delay, new MemorySyncCacheStore());
            var directory = Path.Combine(root, id);
            Directory.CreateDirectory(directory);
            _link = new SyncLibraryLink(directory, new Secrets());
        }

        public GoogleDriveTransport Transport { get; }

        public MemoryAdapter Notes { get; } = new("note", 0);

        public int Runs { get; private set; }

        public int Failures { get; private set; }

        /// <summary>Every marker this device holds, with the bench time it was first seen.</summary>
        public ConcurrentDictionary<string, long> Seen { get; } = new(StringComparer.Ordinal);

        public async Task LinkAsync()
        {
            var session = await LibraryTestKit.OpenOrCreateAsync(Transport, SyncDevice.Passphrase, 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
            await _link.AdoptAsync(session, default);
        }

        public void Give(Edit edit) => _inbox.Enqueue(edit);

        public async Task RunUntilAsync(Stopwatch clock, Func<bool> stop)
        {
            var nextPoll = clock.ElapsedMilliseconds + Random.Shared.Next((int)Poll.TotalMilliseconds);
            while (!stop())
            {
                while (_inbox.TryDequeue(out var edit))
                {
                    var body = Notes.Items.TryGetValue(edit.Note, out var current) ? JsonNode.Parse(current)!.AsObject() : new JsonObject();
                    body[edit.Marker] = _id;
                    body["title"] = edit.Marker;
                    Notes.Put(edit.Note, body.ToJsonString());
                    Seen.TryAdd(edit.Marker, edit.MadeAtMs);
                    _dirty.Add(edit.Note);
                    if (_dirtySinceMs < 0)
                        _dirtySinceMs = clock.ElapsedMilliseconds;
                }

                var now = clock.ElapsedMilliseconds;
                if (_dirty.Count > 0 && now - _dirtySinceMs >= Hold.TotalMilliseconds)
                {
                    var ids = _dirty.ToHashSet(StringComparer.Ordinal);
                    _dirty.Clear();
                    _dirtySinceMs = -1;
                    await RunAsync(SyncScan.Hinted(new Dictionary<string, IReadOnlySet<string>?> { ["note"] = ids }), false, clock);
                }
                else if (now >= nextPoll)
                {
                    nextPoll = now + (long)Poll.TotalMilliseconds;
                    await RunAsync(SyncScan.None, true, clock);
                }
                else
                {
                    await Task.Delay(50);
                }
            }
        }

        public async Task FinalRunAsync()
        {
            var session = await _link.ResumeAsync(Transport, default);
            await new SyncEngine(Transport, session, new[] { Notes }, new SqliteSyncStateStore(_link.StatePath), TimeProvider.System, _id).SyncOnceAsync(default, scan: SyncScan.None);
        }

        private async Task RunAsync(SyncScan scan, bool remoteCheck, Stopwatch clock)
        {
            try
            {
                var store = new SqliteSyncStateStore(_link.StatePath);
                if (remoteCheck && !await SyncRemoteCheck.NeedsRunAsync(Transport, store, TimeProvider.System, _baseline, default))
                    return;
                var session = await _link.ResumeAsync(Transport, default);
                await new SyncEngine(Transport, session, new[] { Notes }, store, TimeProvider.System, _id).SyncOnceAsync(default, scan: scan);
                _baseline = await SyncRemoteCheck.BaselineAsync(store, session.Header, default);
                Runs++;
            }
            catch (SyncTransportException)
            {
                // The host retries a failed run later, and so does the next turn of this loop.
                Failures++;
                _baseline = null;
            }
            var at = clock.ElapsedMilliseconds;
            foreach (var body in Notes.Items.Values)
            {
                foreach (var (key, _) in JsonNode.Parse(body)!.AsObject())
                {
                    if (key.StartsWith('m'))
                        Seen.TryAdd(key, at);
                }
            }
        }
    }

    [BenchFact]
    public async Task A_fleet_of_devices_editing_at_once_converges_and_reports_the_delay()
    {
        var drive = new FakeDriveHandler { Latency = RoundTrip };
        var devices = Enumerable.Range(0, Devices).Select(i => new Device("d" + i.ToString("D2", CultureInfo.InvariantCulture), drive, _root)).ToList();
        foreach (var device in devices)
            await device.LinkAsync();

        var clock = Stopwatch.StartNew();
        var random = new Random(7);
        var edits = new List<(Edit Edit, Device By)>();
        var finished = false;
        var settleUntil = long.MaxValue;
        bool AllSeen() => edits.Count == Edits && devices.All(d => edits.All(e => d.Seen.ContainsKey(e.Edit.Marker)));
        var loops = devices.Select(d => Task.Run(() => d.RunUntilAsync(clock, () => finished && (AllSeen() || clock.ElapsedMilliseconds > settleUntil)))).ToList();

        var startRequests = drive.Requests.Count;
        for (var n = 0; n < Edits; n++)
        {
            var by = devices[random.Next(devices.Count)];
            var edit = new Edit(n, "note" + random.Next(SharedNotes), "m" + n.ToString("D4", CultureInfo.InvariantCulture), clock.ElapsedMilliseconds);
            edits.Add((edit, by));
            by.Give(edit);
            await Task.Delay(EditGap);
        }
        settleUntil = clock.ElapsedMilliseconds + (long)TimeSpan.FromMinutes(2).TotalMilliseconds;
        finished = true;
        await Task.WhenAll(loops);
        var seconds = clock.Elapsed.TotalSeconds;

        // One last look on every device, so the comparison sees the newest merge everywhere.
        foreach (var device in devices)
            await device.FinalRunAsync();

        var delays = new List<long>();
        var missing = 0;
        foreach (var (edit, by) in edits)
        {
            foreach (var device in devices.Where(d => d != by))
            {
                if (device.Seen.TryGetValue(edit.Marker, out var at))
                    delays.Add(at - edit.MadeAtMs);
                else
                    missing++;
            }
        }
        delays.Sort();
        long Pick(double q) => delays.Count == 0 ? -1 : delays[Math.Min(delays.Count - 1, (int)(q * delays.Count))];
        var reference = devices[0].Notes.Items;
        var differing = devices.Count(d => d.Notes.Items.Count != reference.Count || d.Notes.Items.Any(kv => !reference.TryGetValue(kv.Key, out var other) || other != kv.Value));
        var requests = drive.Requests.Count - startRequests;

        var report = string.Create(
            CultureInfo.InvariantCulture,
            $"fleet: {Devices} devices, {Edits} edits {EditGap.TotalMilliseconds:0} ms apart on {SharedNotes} notes, {RoundTrip.TotalMilliseconds:0} ms per request, poll {Poll.TotalSeconds:0.#} s, hold {Hold.TotalSeconds:0.#} s. "
            + $"Delay to another device: min {Pick(0) / 1000.0:0.0} s, median {Pick(0.5) / 1000.0:0.0} s, p95 {Pick(0.95) / 1000.0:0.0} s, max {Pick(1) / 1000.0:0.0} s over {delays.Count} arrivals, {missing} never arrived. "
            + $"Runs {devices.Sum(d => d.Runs)}, failed runs {devices.Sum(d => d.Failures)}, Drive requests {requests} in {seconds:0} s ({requests / seconds * 60 / Devices:0} per device per minute). "
            + $"Devices that differ from the first at the end: {differing}.");
        _output.WriteLine(report);
        if (Environment.GetEnvironmentVariable("SYNC_BENCH_OUT") is { Length: > 0 } path)
            File.AppendAllText(path, report + Environment.NewLine);

        Assert.Equal(0, missing);
        Assert.Equal(0, differing);
    }
}
