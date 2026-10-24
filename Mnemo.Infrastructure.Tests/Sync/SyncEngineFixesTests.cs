using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Crypto;
using Mnemo.Infrastructure.Services.Sync.Engine;
using Mnemo.Infrastructure.Services.Sync.State;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>Engine behaviour that came out of review: bases, joining, quarantine, the bulk-delete override and crash recovery.</summary>
public sealed class SyncEngineFixesTests
{
    private readonly FakeSyncStore _remote = new();
    private readonly ManualTimeProvider _time = new();

    private SyncDevice Device(string id, ISyncStateStore? state = null) => new(id, _remote, _time, 1, state);

    [Fact]
    public async Task Two_step_edit_chains_on_both_sides_still_find_a_common_base()
    {
        var a = Device("a");
        var b = Device("b");
        a.Rows.Put("r1", "{\"x\":0,\"y\":0}");
        await SyncDevice.SettleAsync(new[] { a, b });

        // Neither device sees the other until all of these are done.
        for (var step = 1; step <= 3; step++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            a.Rows.Put("r1", "{\"x\":" + step + ",\"y\":0}");
            await a.RunAsync();
        }
        for (var step = 1; step <= 2; step++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            b.Rows.Put("r1", "{\"x\":0,\"y\":" + step + "}");
            b.Transport.ListLag = 1000;
            await b.RunAsync();
        }
        b.Transport.ListLag = 0;
        await SyncDevice.SettleAsync(new[] { a, b });

        Assert.Equal("{\"x\":3,\"y\":2}", a.Rows.Items["r1"]);
        Assert.Equal(a.Snapshot(), b.Snapshot());
    }

    [Fact]
    public async Task A_device_with_lost_state_takes_the_clouds_newer_value_over_its_stale_copy()
    {
        var a = Device("a");
        var b = Device("b");
        a.Rows.Put("r1", "{\"n\":1}");
        await SyncDevice.SettleAsync(new[] { a, b });
        _time.Advance(TimeSpan.FromMinutes(5));
        a.Rows.Put("r1", "{\"n\":2}");
        await a.RunAsync();

        // b is reinstalled: new device id, empty state, and the old data still on disk.
        var reinstalled = Device("b2");
        reinstalled.Rows.Put("r1", "{\"n\":1}");
        await SyncDevice.SettleAsync(new[] { a, reinstalled });

        Assert.Equal("{\"n\":2}", reinstalled.Rows.Items["r1"]);
        Assert.Equal("{\"n\":2}", a.Rows.Items["r1"]);
    }

    [Fact]
    public async Task A_device_that_joins_with_data_the_cloud_lacks_uploads_it()
    {
        var a = Device("a");
        a.Rows.Put("r1", "{\"n\":1}");
        await a.RunAsync();

        var joiner = Device("j");
        joiner.Rows.Put("mine", "{\"n\":9}");
        await SyncDevice.SettleAsync(new[] { a, joiner });

        Assert.True(a.Rows.Items.ContainsKey("mine"));
        Assert.True(joiner.Rows.Items.ContainsKey("r1"));
    }

    [Fact]
    public async Task A_device_with_a_bad_object_is_set_aside_and_the_others_still_arrive()
    {
        var bad = Device("bad");
        var good = Device("good");
        var reader = Device("reader");
        bad.Rows.Put("from-bad", "{\"n\":1}");
        good.Rows.Put("from-good", "{\"n\":2}");
        await bad.RunAsync();
        await good.RunAsync();
        var name = _remote.Objects.Keys.Single(k => k.StartsWith("devices/bad/", StringComparison.Ordinal));
        _remote.Objects[name][^1] ^= 1;

        var result = await reader.RunAsync();

        Assert.Equal(1, result.Quarantined);
        Assert.True(reader.Rows.Items.ContainsKey("from-good"));
        Assert.False(reader.Rows.Items.ContainsKey("from-bad"));
        var again = await reader.RunAsync();
        Assert.Equal(1, again.Quarantined);
    }

    [Fact]
    public async Task A_mass_delete_runs_once_the_user_confirms_it()
    {
        var a = Device("a");
        for (var i = 0; i < 60; i++)
            a.Rows.Put("r" + i, "{\"n\":" + i + "}");
        await a.RunAsync();
        a.Rows.Items.Clear();
        await Assert.ThrowsAsync<SyncPausedException>(() => a.RunAsync());

        await a.RunAsync(confirmBulkDelete: true);

        var b = Device("b");
        await b.RunAsync();
        Assert.Empty(b.Rows.Items);
    }

    [Fact]
    public async Task Items_that_vanish_only_because_a_parent_went_do_not_trip_the_mass_delete_guard()
    {
        var a = Device("a");
        for (var i = 0; i < 60; i++)
            a.Rows.Put("r" + i, "{\"n\":" + i + "}");
        await a.RunAsync();
        a.Rows.Items.Clear();
        a.Rows.Direct = (_, body) => !body!.Contains("\"n\"");

        var result = await a.RunAsync();

        Assert.Equal(60, result.Emitted);
    }

    [Fact]
    public async Task A_crash_right_after_an_apply_is_not_mistaken_for_a_local_edit_on_restart()
    {
        for (var kill = 1; kill <= 14; kill++)
        {
            var store = new FakeSyncStore();
            var a = new SyncDevice("a", store, _time);
            var probeState = new InMemorySyncStateStore();
            var probe = new SyncDevice("p", store, _time, 1, probeState);
            a.Rows.Put("r1", "{\"n\":1}");
            await SyncDevice.SettleAsync(new[] { a, probe });
            _time.Advance(TimeSpan.FromSeconds(30));
            a.Rows.Put("r1", "{\"n\":2}");
            await a.RunAsync();

            probe.State = new CrashingStateStore(probeState, kill);
            try
            {
                await probe.RunAsync();
            }
            catch (InvalidOperationException)
            {
            }
            probe.State = probeState;
            var resumed = await probe.RunAsync();

            Assert.Equal(0, resumed.Emitted);
            Assert.Equal("{\"n\":2}", probe.Rows.Items["r1"]);
            var entity = (await probeState.LoadAsync(default))!.Entities["row/r1"];
            Assert.True(entity.Heads.Count == 1, "kill " + kill + ": " + string.Join(" | ", entity.Heads.Select(h => string.Join(",", h.Vv.Select(v => v.Key + v.Value)) + " " + h.Body)));
        }
    }

    [Fact]
    public async Task A_crash_while_applying_a_new_entity_does_not_revert_a_later_remote_edit()
    {
        for (var kill = 1; kill <= 14; kill++)
        {
            var store = new FakeSyncStore();
            var a = new SyncDevice("a", store, _time);
            var probeState = new InMemorySyncStateStore();
            var probe = new SyncDevice("p", store, _time, 1, probeState);
            a.Rows.Put("seed", "{}");
            await SyncDevice.SettleAsync(new[] { a, probe });
            a.Rows.Put("fresh", "{\"n\":1}");
            await a.RunAsync();

            probe.State = new CrashingStateStore(probeState, kill);
            try
            {
                await probe.RunAsync();
            }
            catch (InvalidOperationException)
            {
            }
            probe.State = probeState;

            _time.Advance(TimeSpan.FromSeconds(30));
            a.Rows.Put("fresh", "{\"n\":2}");
            await SyncDevice.SettleAsync(new[] { a, probe });

            Assert.True(probe.Rows.Items["fresh"] == "{\"n\":2}", "kill " + kill);
            Assert.Equal(a.Snapshot(), probe.Snapshot());
        }
    }

    [Fact]
    public async Task A_quarantined_device_is_read_again_once_the_user_clears_it()
    {
        var bad = Device("bad");
        var reader = Device("reader");
        bad.Rows.Put("r1", "{\"n\":1}");
        await bad.RunAsync();
        var name = _remote.Objects.Keys.Single(k => k.StartsWith("devices/bad/", StringComparison.Ordinal));
        var good = (byte[])_remote.Objects[name].Clone();
        _remote.Objects[name][^1] ^= 1;
        await reader.RunAsync();
        _remote.Objects[name] = good;

        var stillSetAside = await reader.RunAsync();
        Assert.Equal(1, stillSetAside.Quarantined);
        Assert.False(reader.Rows.Items.ContainsKey("r1"));

        await reader.ClearQuarantineAsync(null);
        var after = await reader.RunAsync();

        Assert.Equal(0, after.Quarantined);
        Assert.True(reader.Rows.Items.ContainsKey("r1"));
    }

    private sealed class CrashingStateStore : ISyncStateStore
    {
        private readonly ISyncStateStore _inner;
        private int _remaining;

        public CrashingStateStore(ISyncStateStore inner, int savesBeforeCrash)
        {
            _inner = inner;
            _remaining = savesBeforeCrash;
        }

        public Task<SyncState?> LoadAsync(CancellationToken cancellationToken) => _inner.LoadAsync(cancellationToken);

        public async Task SaveAsync(SyncState state, CancellationToken cancellationToken)
        {
            if (--_remaining < 0)
                throw new InvalidOperationException("crash");
            await _inner.SaveAsync(state, cancellationToken);
        }
    }
}
