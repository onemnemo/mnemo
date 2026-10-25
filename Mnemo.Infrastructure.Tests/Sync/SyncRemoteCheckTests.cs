using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Engine;
using Mnemo.Infrastructure.Services.Sync.State;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class SyncRemoteCheckTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "mnemo-remote-check-" + Guid.NewGuid().ToString("N"));
    private readonly Dictionary<string, SyncRemoteBaseline?> _baselines = new(StringComparer.Ordinal);

    public SyncRemoteCheckTests()
    {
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
            // A state file still open is left for the temp folder cleanup.
        }
    }

    /// <summary>A whole run, then the baseline the host would keep: the header the run opened and what still waits.</summary>
    private async Task RunAsync(SyncDevice device, FakeSyncStore remote)
    {
        await device.RunAsync();
        var header = remote.Objects.Keys.Where(n => n.StartsWith("library/", StringComparison.Ordinal)).Order(StringComparer.Ordinal).Last();
        _baselines[device.Id] = await SyncRemoteCheck.BaselineAsync(device.State, new SyncObjectInfo(header, remote.Objects[header].Length), default);
    }

    private Task<bool> NeedsAsync(SyncDevice device, ManualTimeProvider time) =>
        SyncRemoteCheck.NeedsRunAsync(device.Transport, device.State, time, _baselines.GetValueOrDefault(device.Id), default);

    private async Task<(FakeSyncStore Remote, ManualTimeProvider Time, SyncDevice A, SyncDevice B)> PairAsync(bool sqlite, bool bWrites = true)
    {
        var remote = new FakeSyncStore();
        var time = new ManualTimeProvider();
        var a = new SyncDevice("a", remote, time, state: sqlite ? new SqliteSyncStateStore(Path.Combine(_root, "a.db")) : null);
        var b = new SyncDevice("b", remote, time, state: sqlite ? new SqliteSyncStateStore(Path.Combine(_root, "b.db")) : null);
        a.Rows.Put("r1", "{\"n\":1}");
        if (bWrites)
            b.Rows.Put("r2", "{\"n\":2}");
        for (var round = 0; round < 2; round++)
        {
            await RunAsync(a, remote);
            await RunAsync(b, remote);
        }
        return (remote, time, a, b);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Nothing_new_needs_no_run_and_another_devices_write_does(bool sqlite)
    {
        var (remote, time, a, b) = await PairAsync(sqlite);
        Assert.False(await NeedsAsync(b, time));

        a.Rows.Put("r1", "{\"n\":3}");
        await RunAsync(a, remote);

        Assert.True(await NeedsAsync(b, time));
        await RunAsync(b, remote);
        Assert.False(await NeedsAsync(b, time));
        Assert.Equal("{\"n\":3}", b.Rows.Items["r1"]);
    }

    [Fact]
    public async Task Without_a_baseline_the_answer_is_a_run_and_without_state_only_remote_writes_count()
    {
        var (remote, time, _, b) = await PairAsync(sqlite: false);
        var header = _baselines[b.Id]!.Header;
        _baselines.Remove(b.Id);
        Assert.True(await NeedsAsync(b, time));

        var empty = new SyncDevice("c", remote, time);
        var none = new SyncRemoteBaseline(header, SyncStateOutline.WaitingMark(0, 0, 0));
        Assert.True(await SyncRemoteCheck.NeedsRunAsync(empty.Transport, empty.State, time, none, default));
        foreach (var name in remote.Objects.Keys.Where(n => n.StartsWith("devices/", StringComparison.Ordinal)).ToList())
            remote.Objects.Remove(name);
        Assert.False(await SyncRemoteCheck.NeedsRunAsync(empty.Transport, empty.State, time, none, default));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Changes_waiting_to_go_up_need_a_run(bool sqlite)
    {
        var (_, time, a, _) = await PairAsync(sqlite);
        a.Rows.Put("r1", "{\"n\":4}");
        a.Transport.FailPuts = SyncTransportFailure.Transient;
        await Assert.ThrowsAnyAsync<Exception>(() => a.RunAsync());

        Assert.True(await NeedsAsync(a, time));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task A_record_stuck_waiting_for_its_parent_does_not_start_a_run_every_poll(bool sqlite)
    {
        var (remote, time, a, b) = await PairAsync(sqlite);
        a.Docs.Put("d1", "{\"parent\":\"nowhere\",\"blocks\":[]}");
        await RunAsync(a, remote);
        await RunAsync(b, remote);
        Assert.False(b.Docs.Items.ContainsKey("d1"));
        Assert.Equal(1, (await b.State.LoadAsync(default))!.Pending.Count);

        Assert.False(await NeedsAsync(b, time));
    }

    [Fact]
    public async Task A_new_header_version_needs_a_run()
    {
        var (remote, time, _, b) = await PairAsync(sqlite: false, bWrites: false);
        remote.Objects["library/00000002.json"] = new byte[] { 1, 2, 3 };
        remote.WrittenAt["library/00000002.json"] = remote.ListCalls;

        Assert.True(await NeedsAsync(b, time));
    }

    [Fact]
    public async Task A_header_of_the_same_name_but_another_size_needs_a_run()
    {
        var (remote, time, _, b) = await PairAsync(sqlite: false, bWrites: false);
        remote.Objects["library/00000001.json"] = remote.Objects["library/00000001.json"].Concat(new byte[] { 32 }).ToArray();

        Assert.True(await NeedsAsync(b, time));
    }

    [Fact]
    public async Task A_library_replaced_under_a_device_that_only_reads_needs_a_run()
    {
        var (remote, time, _, b) = await PairAsync(sqlite: false, bWrites: false);
        remote.Objects.Clear();
        var c = new SyncDevice("c", remote, time);
        c.Rows.Put("r9", "{\"n\":9}");
        await c.RunAsync();

        Assert.True(await NeedsAsync(b, time));
    }

    [Fact]
    public async Task A_cleared_cloud_needs_a_run_so_the_run_can_say_what_happened()
    {
        var (remote, time, _, b) = await PairAsync(sqlite: false);
        foreach (var name in remote.Objects.Keys.Where(n => n.StartsWith("devices/", StringComparison.Ordinal)).ToList())
            remote.Objects.Remove(name);
        Assert.True(await NeedsAsync(b, time));

        remote.Objects.Clear();
        Assert.True(await NeedsAsync(b, time));
    }

    [Fact]
    public async Task A_cursor_ahead_of_what_the_cloud_lists_needs_a_run()
    {
        var (_, time, _, b) = await PairAsync(sqlite: false);
        var state = (await b.State.LoadAsync(default))!;
        state.Cursors["a"] = 99;
        await b.State.SaveAsync(state, default);

        Assert.True(await NeedsAsync(b, time));
    }

    [Fact]
    public async Task An_own_changeset_the_listing_does_not_show_yet_needs_a_run()
    {
        var (_, time, a, _) = await PairAsync(sqlite: false);
        var state = (await a.State.LoadAsync(default))!;
        var newest = $"devices/a/c/{state.NextSeq - 1:D12}.chg";
        a.Transport.HideFromListings = n => n == newest;

        Assert.True(await NeedsAsync(a, time));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task A_wanted_asset_runs_only_once_its_retry_is_due(bool sqlite)
    {
        var (_, time, _, b) = await PairAsync(sqlite);
        var state = (await b.State.LoadAsync(default))!;
        state.Want("img.png", new WantedBlob { Attempts = 1, NextTryMs = time.GetUtcNow().AddMinutes(5).ToUnixTimeMilliseconds() });
        await b.State.SaveAsync(state, default);
        Assert.False(await NeedsAsync(b, time));

        time.Advance(TimeSpan.FromMinutes(6));
        Assert.True(await NeedsAsync(b, time));
    }

    [Fact]
    public async Task Changesets_of_a_quarantined_device_do_not_start_runs()
    {
        var (remote, time, a, b) = await PairAsync(sqlite: false);
        var state = (await b.State.LoadAsync(default))!;
        state.Quarantined["a"] = "bad";
        await b.State.SaveAsync(state, default);
        a.Rows.Put("r1", "{\"n\":5}");
        await RunAsync(a, remote);

        Assert.False(await NeedsAsync(b, time));
    }

    [Theory]
    [InlineData("none")]
    [InlineData("quarantined")]
    [InlineData("applying")]
    [InlineData("rescan")]
    [InlineData("wanted")]
    public async Task The_sqlite_outline_matches_the_loaded_state(string field)
    {
        var (_, _, a, _) = await PairAsync(sqlite: true);
        var store = (SqliteSyncStateStore)a.State;
        var state = (await store.LoadAsync(default))!;
        switch (field)
        {
            case "quarantined":
                state.Quarantined["b"] = "bad";
                break;
            case "applying":
                state.Applying = "row/r1";
                break;
            case "rescan":
                state.RescanIds.Add("row/r1");
                break;
            case "wanted":
                state.Want("img.png", new WantedBlob { NextTryMs = 1234 });
                break;
        }
        await store.SaveAsync(state, default);

        var outline = await store.ReadOutlineAsync(default);
        var loaded = SyncStateOutline.From((await store.LoadAsync(default))!);
        Assert.NotNull(outline);
        Assert.Equal(loaded.DeviceId, outline.DeviceId);
        Assert.Equal(loaded.NextSeq, outline.NextSeq);
        Assert.Equal(loaded.Cursors.OrderBy(c => c.Key), outline.Cursors.OrderBy(c => c.Key));
        Assert.Equal(loaded.Quarantined.Order(), outline.Quarantined.Order());
        Assert.Equal(loaded.MustRun, outline.MustRun);
        Assert.Equal(loaded.Waiting, outline.Waiting);
        Assert.Equal(loaded.NextWantedTryMs, outline.NextWantedTryMs);
        Assert.Equal(field is "applying", outline.MustRun);
    }
}
