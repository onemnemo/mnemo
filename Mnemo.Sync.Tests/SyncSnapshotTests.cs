using System.Diagnostics;
using System.Globalization;
using Mnemo.Sync;
using Mnemo.Sync.Codec;
using Mnemo.Sync.Engine;
using Xunit.Abstractions;

namespace Mnemo.Sync.Tests;

public sealed class SyncSnapshotTests
{
    private readonly FakeSyncStore _remote = new();
    private readonly ManualTimeProvider _time = new();
    private readonly ITestOutputHelper _output;

    public SyncSnapshotTests(ITestOutputHelper output)
    {
        _output = output;
        _remote.Clock = _time.GetUtcNow;
    }

    private SyncDevice Device(string id) => new(id, _remote, _time);

    private static readonly SyncOptions Often = new() { SnapshotEvery = 5 };

    private List<string> Changesets(string device) =>
        _remote.Objects.Keys.Where(k => k.StartsWith($"devices/{device}/c/", StringComparison.Ordinal)).ToList();

    /// <summary>One changeset per run: each run edits a row and adds one.</summary>
    private static async Task WriteChangesetsAsync(SyncDevice device, int count, SyncOptions? options = null, int from = 0)
    {
        for (var i = from; i < from + count; i++)
        {
            device.Rows.Put("r" + (i % 50).ToString(CultureInfo.InvariantCulture), "{\"n\":" + i.ToString(CultureInfo.InvariantCulture) + "}");
            await device.RunAsync(options);
        }
    }

    [Fact]
    public async Task A_device_far_behind_starts_from_the_newest_snapshot()
    {
        var a = Device("a");
        await WriteChangesetsAsync(a, 1000);

        var quick = Device("quick");
        quick.Transport.MaxParallelReads = 4;
        await quick.RunAsync();
        var slow = Device("slow");
        await slow.RunAsync(new SyncOptions { JoinFromSnapshotsAbove = long.MaxValue });

        Assert.Equal(a.Snapshot(), slow.Snapshot());
        Assert.Equal(a.Snapshot(), quick.Snapshot());
        Assert.Equal(1000, slow.Transport.Gets.Count(g => g.Contains("/c/", StringComparison.Ordinal)));
        // One snapshot, then only the changesets written after it.
        Assert.Single(quick.Transport.Gets, g => g.EndsWith(".snp", StringComparison.Ordinal));
        Assert.True(quick.Transport.Gets.Count < 256, $"read {quick.Transport.Gets.Count} objects");
    }

    [Fact]
    public async Task Old_changesets_are_deleted_once_every_device_has_read_them_and_a_new_device_still_joins()
    {
        var a = Device("a");
        var b = Device("b");
        await WriteChangesetsAsync(a, 10, Often);
        await b.RunAsync(Often);
        await a.RunAsync(Often);
        Assert.Equal(10, Changesets("a").Count);

        // Nothing is deleted while it is younger than a week.
        _time.Advance(TimeSpan.FromDays(8));
        await b.RunAsync(Often);
        await a.RunAsync(Often);

        Assert.Equal(new[] { "devices/a/c/000000000010.chg" }, Changesets("a"));
        var c = Device("c");
        await c.RunAsync(Often);
        Assert.Equal(a.Snapshot(), c.Snapshot());
        Assert.Equal(a.Snapshot(), b.Snapshot());
    }

    [Fact]
    public async Task Changesets_another_device_has_not_read_stay()
    {
        var a = Device("a");
        var b = Device("b");
        await WriteChangesetsAsync(a, 6, Often);
        await b.RunAsync(Often);
        await WriteChangesetsAsync(a, 6, Often, from: 6);

        _time.Advance(TimeSpan.FromDays(8));
        await a.RunAsync(Often);

        // b read up to 6, so 7 and later stay.
        Assert.Equal(6, Changesets("a").Count);
        Assert.Equal("devices/a/c/000000000007.chg", Changesets("a").Min(StringComparer.Ordinal));
    }

    [Fact]
    public async Task A_device_without_a_snapshot_stops_all_deletion()
    {
        var a = Device("a");
        var b = Device("b");
        await WriteChangesetsAsync(a, 6, Often);
        b.Rows.Put("own", "{\"n\":1}");
        await b.RunAsync(Often);
        foreach (var name in _remote.Objects.Keys.Where(k => k.StartsWith("devices/b/s/", StringComparison.Ordinal)).ToList())
            _remote.Objects.Remove(name);
        Assert.True(_remote.Objects.Keys.Count(k => k.StartsWith("devices/a/s/", StringComparison.Ordinal)) > 0);

        _time.Advance(TimeSpan.FromDays(8));
        await a.RunAsync(Often);

        Assert.Equal(6, Changesets("a").Count);
    }

    [Fact]
    public async Task A_device_that_comes_back_after_months_catches_up_from_the_snapshot()
    {
        var a = Device("a");
        var b = Device("b");
        await WriteChangesetsAsync(a, 6, Often);
        await b.RunAsync(Often);

        // b goes quiet. After 90 days it no longer holds back a's cleanup.
        _time.Advance(TimeSpan.FromDays(91));
        await WriteChangesetsAsync(a, 6, Often, from: 6);
        _time.Advance(TimeSpan.FromDays(8));
        await a.RunAsync(Often);
        Assert.Single(Changesets("a"));

        b.Rows.Put("while-away", "{\"n\":1}");
        await SyncDevice.SettleAsync(new[] { a, b });

        Assert.Equal(a.Snapshot(), b.Snapshot());
        Assert.Equal("{\"n\":1}", a.Rows.Items["while-away"]);
        Assert.Equal("{\"n\":11}", b.Rows.Items["r11"]);
    }

    [Fact]
    public async Task A_tampered_snapshot_sets_its_device_aside()
    {
        var a = Device("a");
        await WriteChangesetsAsync(a, 6, Often);
        var snapshot = _remote.Objects.Keys.Where(k => k.StartsWith("devices/a/s/", StringComparison.Ordinal) && k.EndsWith(".snp", StringComparison.Ordinal)).Max(StringComparer.Ordinal)!;
        _remote.Objects[snapshot][^1] ^= 1;

        var c = Device("c");
        var result = await c.RunAsync(new SyncOptions { JoinFromSnapshotsAbove = 2 });

        Assert.Equal(1, result.Quarantined);
        Assert.Empty(c.Rows.Items);
    }

    [Fact]
    public async Task A_device_whose_snapshot_is_too_large_still_lets_the_others_clean_up()
    {
        var a = Device("a");
        var b = Device("b");
        await WriteChangesetsAsync(a, 6, Often);
        b.Transport.MaxObjectBytes = 120;
        await b.RunAsync(Often);
        Assert.DoesNotContain(_remote.Objects.Keys, k => k.StartsWith("devices/b/s/", StringComparison.Ordinal) && k.EndsWith(".snp", StringComparison.Ordinal));

        _time.Advance(TimeSpan.FromDays(8));
        await a.RunAsync(Often);

        Assert.Single(Changesets("a"));
    }

    [Fact]
    public async Task A_restored_older_copy_of_a_device_stops_after_cleanup_removed_its_old_slots()
    {
        var a = Device("a");
        await WriteChangesetsAsync(a, 3, Often);
        var restored = await a.State.LoadAsync(default);
        var backup = new Mnemo.Sync.State.InMemorySyncStateStore();
        await backup.SaveAsync(restored!, default);
        await WriteChangesetsAsync(a, 6, Often, from: 3);
        _time.Advance(TimeSpan.FromDays(8));
        await a.RunAsync(Often);
        Assert.Single(Changesets("a"));

        // The copy's next slot is free now, and a listing that trails hides the newest changeset.
        var copy = new SyncDevice("a", _remote, _time, state: backup);
        copy.Transport.HideFromListings = name => name.StartsWith("devices/a/c/", StringComparison.Ordinal);
        copy.Rows.Put("from-copy", "{\"n\":1}");

        var paused = await Assert.ThrowsAsync<SyncPausedException>(() => copy.RunAsync(Often));
        Assert.Equal(SyncPauseReason.DeviceIdentityConflict, paused.Reason);
    }

    [Fact]
    public async Task A_gap_the_newest_snapshot_does_not_cover_waits_without_reading_it()
    {
        var a = Device("a");
        await WriteChangesetsAsync(a, 3, Often);
        var b = Device("b");
        await b.RunAsync(Often);
        // No snapshot after these, so a's newest covers only its first changeset.
        await WriteChangesetsAsync(a, 3, from: 3);
        var missing = "devices/a/c/000000000004.chg";
        var bytes = _remote.Objects[missing];
        _remote.Objects.Remove(missing);
        b.Transport.Gets.Clear();

        await b.RunAsync(Often);

        Assert.DoesNotContain(b.Transport.Gets, g => g.EndsWith(".snp", StringComparison.Ordinal));
        Assert.False(b.Rows.Items.ContainsKey("r4"));
        _remote.Objects[missing] = bytes;
        await b.RunAsync(Often);
        Assert.Equal(a.Snapshot(), b.Snapshot());
    }

    [Fact]
    public async Task Snapshot_progress_is_kept_in_the_sqlite_state()
    {
        var path = Path.Combine(Path.GetTempPath(), "mnemo_sync_snap_" + Guid.NewGuid().ToString("N") + ".db");
        try
        {
            var store = new Mnemo.Sync.State.SqliteSyncStateStore(path);
            var a = new SyncDevice("a", _remote, _time, state: store);
            await WriteChangesetsAsync(a, 6, Often);
            var b = Device("b");
            await b.RunAsync(Often);
            _time.Advance(TimeSpan.FromDays(8));
            await a.RunAsync(Often);

            var loaded = await new Mnemo.Sync.State.SqliteSyncStateStore(path).LoadAsync(default);
            Assert.True(loaded!.Snapshots.N > 0);
            Assert.Equal(6, loaded.Snapshots.OwnSeq);
            Assert.Equal(6, loaded.Snapshots.Peers["b"].CursorOfThisDevice);
            Assert.Single(Changesets("a"));
        }
        finally
        {
            Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
            File.Delete(path);
        }
    }

    [Fact]
    public void A_snapshot_in_a_format_this_version_does_not_know_is_skipped()
    {
        var known = new SyncSnapshot(SyncSnapshot.CurrentFormat, "a", 1, new Dictionary<string, long>(), 3, new List<SyncRecord>());
        var later = known with { Format = SyncSnapshot.CurrentFormat + 1 };

        Assert.NotNull(SyncCodec.UnpackSnapshot(SyncCodec.PackSnapshot(known)));
        Assert.Null(SyncCodec.UnpackSnapshot(SyncCodec.PackSnapshot(later)));
    }

    [Fact]
    public async Task Parallel_reads_stop_at_a_changeset_that_is_not_there_yet()
    {
        var a = Device("a");
        await WriteChangesetsAsync(a, 8);
        foreach (var name in _remote.Objects.Keys.Where(k => k.StartsWith("devices/a/s/", StringComparison.Ordinal)).ToList())
            _remote.Objects.Remove(name);
        var missing = "devices/a/c/000000000004.chg";
        var bytes = _remote.Objects[missing];
        _remote.Objects.Remove(missing);

        var b = Device("b");
        b.Transport.MaxParallelReads = 4;
        await b.RunAsync();
        Assert.Equal(new[] { "r0", "r1", "r2" }, b.Rows.Items.Keys.Order(StringComparer.Ordinal));

        _remote.Objects[missing] = bytes;
        await b.RunAsync();
        Assert.Equal(a.Snapshot(), b.Snapshot());
    }

    /// <summary>Join time for a library of many changesets, with a delay on every read like a real store has.</summary>
    [BenchFact]
    public async Task Join_time_before_and_after_snapshots()
    {
        var count = int.Parse(Environment.GetEnvironmentVariable("SYNC_BENCH_CHANGESETS") ?? "3000", CultureInfo.InvariantCulture);
        var delay = TimeSpan.FromMilliseconds(int.Parse(Environment.GetEnvironmentVariable("SYNC_BENCH_READ_MS") ?? "100", CultureInfo.InvariantCulture));
        var a = Device("a");
        await WriteChangesetsAsync(a, count);

        // The device that joins from snapshots goes first, so it cannot use a snapshot the other one wrote.
        var after = Device("after");
        after.Transport.ReadDelay = delay;
        after.Transport.MaxParallelReads = 4;
        var watch = Stopwatch.StartNew();
        await after.RunAsync();
        var afterTime = watch.Elapsed;

        var parallel = Device("parallel");
        parallel.Transport.ReadDelay = delay;
        parallel.Transport.MaxParallelReads = 4;
        watch.Restart();
        await parallel.RunAsync(new SyncOptions { JoinFromSnapshotsAbove = long.MaxValue });
        var parallelTime = watch.Elapsed;

        var before = Device("before");
        before.Transport.ReadDelay = delay;
        watch.Restart();
        await before.RunAsync(new SyncOptions { JoinFromSnapshotsAbove = long.MaxValue });
        var beforeTime = watch.Elapsed;

        Assert.Equal(a.Snapshot(), before.Snapshot());
        Assert.Equal(a.Snapshot(), after.Snapshot());
        Assert.Equal(a.Snapshot(), parallel.Snapshot());
        _output.WriteLine($"{count} changesets, {delay.TotalMilliseconds} ms per read");
        _output.WriteLine($"before: {beforeTime.TotalSeconds:F1} s, {before.Transport.Gets.Count} reads");
        _output.WriteLine($"parallel reads only: {parallelTime.TotalSeconds:F1} s, {parallel.Transport.Gets.Count} reads");
        _output.WriteLine($"after: {afterTime.TotalSeconds:F1} s, {after.Transport.Gets.Count} reads");
    }
}
