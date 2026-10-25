using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Crypto;
using Mnemo.Infrastructure.Services.Sync.Engine;
using Mnemo.Infrastructure.Services.Sync.State;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class SyncPartialScanTests
{
    /// <summary>The memory adapter, able to read single entities.</summary>
    private sealed class PartialRows : ISyncPartialScanAdapter
    {
        public MemoryAdapter Inner { get; } = new("row", 0);

        public int PartialScans { get; private set; }

        public int FullScans { get; private set; }

        public string Kind => Inner.Kind;

        public int SchemaVersion => Inner.SchemaVersion;

        public int Tier => Inner.Tier;

        public Task<IReadOnlyList<SyncEntity>> ScanAsync(CancellationToken cancellationToken)
        {
            FullScans++;
            return Inner.ScanAsync(cancellationToken);
        }

        public async Task<IReadOnlyList<SyncEntity>> ScanAsync(IReadOnlySet<string> entityIds, CancellationToken cancellationToken)
        {
            PartialScans++;
            return (await Inner.ScanAsync(cancellationToken)).Where(e => entityIds.Contains(e.Id)).ToList();
        }

        public Task<SyncApplyResult> ApplyAsync(string entityId, string? body, string? expectedLocalBody, CancellationToken cancellationToken) =>
            Inner.ApplyAsync(entityId, body, expectedLocalBody, cancellationToken);

        public string Merge(SyncMergeInput input) => Inner.Merge(input);
    }

    private static async Task<Func<SyncScan, Task<SyncRunResult>>> EngineAsync(ISyncEntityAdapter adapter)
    {
        var transport = new FakeSyncTransport(new FakeSyncStore());
        var library = await LibrarySession.OpenOrCreateAsync(transport, SyncDevice.Passphrase, 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
        var engine = new SyncEngine(transport, library, new[] { adapter }, new InMemorySyncStateStore(), new ManualTimeProvider(), "a");
        return scan => engine.SyncOnceAsync(default, false, scan);
    }

    private static SyncScan Ids(string kind, params string[] ids) =>
        SyncScan.Hinted(new Dictionary<string, IReadOnlySet<string>?> { [kind] = ids.ToHashSet(StringComparer.Ordinal) });

    [Fact]
    public async Task Only_hinted_ids_are_read_and_only_they_can_be_reported_as_deleted()
    {
        var rows = new PartialRows();
        var run = await EngineAsync(rows);
        foreach (var id in new[] { "r1", "r2", "r3", "r4" })
            rows.Inner.Put(id, "{\"n\":0}");
        await run(SyncScan.Full);

        rows.Inner.Put("r1", "{\"n\":1}");
        rows.Inner.Put("r2", "{\"n\":2}");
        rows.Inner.Remove("r3");
        rows.Inner.Remove("r4");
        var hinted = await run(Ids("row", "r1", "r3"));

        Assert.Equal(2, hinted.Emitted);
        Assert.Equal(1, rows.PartialScans);
        Assert.Equal(1, rows.FullScans);

        var full = await run(SyncScan.Full);
        Assert.Equal(2, full.Emitted);
    }

    [Fact]
    public async Task An_adapter_without_partial_reads_reads_its_whole_kind_for_hinted_ids()
    {
        var rows = new MemoryAdapter("row", 0);
        var run = await EngineAsync(rows);
        rows.Put("r1", "{\"n\":0}");
        rows.Put("r2", "{\"n\":0}");
        await run(SyncScan.Full);
        rows.Put("r2", "{\"n\":2}");

        Assert.Equal(1, (await run(Ids("row", "r1"))).Emitted);
    }

    [Fact]
    public void Hints_name_ids_and_a_whole_kind_wins_over_them()
    {
        var hints = new SyncHints();
        hints.Changed("row", "r1");
        hints.Changed("row", "r2");
        hints.Changed("doc", "d1");
        hints.Changed("doc");
        hints.Changed("doc", "d2");

        var scan = SyncScan.Hinted(hints.Take());

        Assert.Equal(new[] { "r1", "r2" }, scan.IdsFor("row")!.Order(StringComparer.Ordinal));
        Assert.Null(scan.IdsFor("doc"));
        Assert.True(scan.Includes("doc"));
        Assert.False(scan.Includes("note"));
        Assert.False(hints.Any);
        Assert.Null(SyncScan.Full.IdsFor("row"));
    }

    [Fact]
    public void A_kind_with_too_many_ids_is_read_whole()
    {
        var hints = new SyncHints();
        for (var i = 0; i <= SyncHints.MaxIdsPerKind; i++)
            hints.Changed("row", "r" + i);

        Assert.Null(Assert.Single(hints.Take()).Value);
    }

    [Fact]
    public void Restored_hints_merge_with_new_ones()
    {
        var hints = new SyncHints();
        hints.Changed("row", "r1");
        var taken = hints.Take();
        hints.Changed("row", "r2");

        hints.Restore(taken);

        Assert.Equal(new[] { "r1", "r2" }, hints.Take()["row"]!.Order(StringComparer.Ordinal));
    }

    [Fact]
    public void Exactly_the_id_limit_stays_a_list_of_ids()
    {
        var hints = new SyncHints();
        for (var i = 0; i < SyncHints.MaxIdsPerKind; i++)
            hints.Changed("row", "r" + i);

        Assert.Equal(SyncHints.MaxIdsPerKind, Assert.Single(hints.Take()).Value!.Count);
    }

    private static async Task<(PartialRows Rows, Func<SyncScan, Task<SyncRunResult>> Run)> TwoThousandAsync()
    {
        var rows = new PartialRows();
        var run = await EngineAsync(rows);
        for (var i = 0; i < 2000; i++)
            rows.Inner.Put("r" + i, "{\"n\":0}");
        await run(SyncScan.Full);
        return (rows, run);
    }

    private static string[] Delete(PartialRows rows, int count)
    {
        var ids = Enumerable.Range(0, count).Select(i => "r" + i).ToArray();
        foreach (var id in ids)
            rows.Inner.Remove(id);
        return ids;
    }

    [Fact]
    public async Task A_hinted_delete_of_a_few_items_is_weighed_against_the_whole_kind()
    {
        var (rows, run) = await TwoThousandAsync();
        var ids = Delete(rows, 51);

        Assert.Equal(51, (await run(Ids("row", ids))).Emitted);
    }

    [Fact]
    public async Task A_full_scan_of_the_same_few_deletes_does_not_pause_either()
    {
        var (rows, run) = await TwoThousandAsync();
        Delete(rows, 51);

        Assert.Equal(51, (await run(SyncScan.Full)).Emitted);
    }

    [Fact]
    public async Task A_hinted_delete_of_a_large_share_pauses()
    {
        var (rows, run) = await TwoThousandAsync();
        var ids = Delete(rows, 450);

        var paused = await Assert.ThrowsAsync<SyncPausedException>(() => run(Ids("row", ids)));
        Assert.Equal(SyncPauseReason.BulkDelete, paused.Reason);
    }

    [Fact]
    public async Task An_edit_that_made_an_apply_stale_is_found_by_the_next_run_whatever_it_scans()
    {
        var remote = new FakeSyncStore();
        var time = new ManualTimeProvider();
        var a = new SyncDevice("a", remote, time);
        var b = new SyncDevice("b", remote, time);
        a.Rows.Put("r1", "{\"n\":0}");
        await SyncDevice.SettleAsync(new[] { a, b });
        a.Rows.Put("r1", "{\"n\":1}");
        await a.RunAsync();
        b.Rows.BeforeApply = () => b.Rows.Put("r1", "{\"n\":2}");
        b.Scan = SyncScan.None;

        var stale = await b.RunAsync();
        Assert.Equal(0, stale.Emitted);
        Assert.Equal(1, stale.Pending);

        Assert.Equal(1, (await b.RunAsync()).Emitted);
    }
}
