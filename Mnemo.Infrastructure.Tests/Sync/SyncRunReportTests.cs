using Mnemo.Infrastructure.Services.Sync.Engine;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class SyncRunReportTests
{
    [Fact]
    public async Task A_run_names_the_ids_it_applied_and_the_hint_sequence_after_its_applies()
    {
        var remote = new FakeSyncStore();
        var time = new ManualTimeProvider();
        var a = new SyncDevice("a", remote, time);
        var b = new SyncDevice("b", remote, time);
        a.Rows.Put("r1", """{"v":1}""");
        a.Rows.Put("r2", """{"v":2}""");
        await a.RunAsync();
        await b.RunAsync();
        a.Rows.Put("r1", """{"v":3}""");
        await a.RunAsync();

        var hints = new SyncHints();
        hints.Changed("row", "unrelated");
        b.Rows.BeforeApply = () => hints.Changed("row", "r1");
        var engine = new SyncEngine(b.Transport, await OpenAsync(b), new[] { b.Rows, b.Docs }, b.State, time, "b", hints: hints);

        var result = await engine.SyncOnceAsync(default);

        Assert.Equal(new[] { "r1" }, result.AppliedIds["row"]);
        Assert.Equal(hints.Sequence, result.HintMark);
        hints.Discard("row", result.AppliedIds["row"], result.HintMark);
        Assert.Equal(new[] { "unrelated" }, hints.Take()["row"]!);
    }

    [Fact]
    public async Task A_bulk_delete_pause_says_which_kind_and_how_many()
    {
        var device = new SyncDevice("a", new FakeSyncStore(), new ManualTimeProvider());
        for (var i = 0; i < 10; i++)
            device.Rows.Put("r" + i, """{"v":1}""");
        await device.RunAsync();
        for (var i = 0; i < 10; i++)
            device.Rows.Remove("r" + i);

        var paused = await Assert.ThrowsAsync<SyncPausedException>(() =>
            device.RunAsync(new SyncOptions(BulkDeleteMinimum: 2, BulkDeleteFraction: 0.2)));

        Assert.Equal(SyncPauseReason.BulkDelete, paused.Reason);
        Assert.Equal("row", paused.Kind);
        Assert.Equal(10, paused.Count);
        Assert.Equal(10, paused.Total);
    }

    private static Task<Mnemo.Infrastructure.Services.Sync.Crypto.LibrarySession> OpenAsync(SyncDevice device) =>
        LibraryTestKit.OpenOrCreateAsync(device.Transport, SyncDevice.Passphrase, 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
}
