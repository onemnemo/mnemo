using System.Net;
using Mnemo.Sync;
using Mnemo.Host.Sync;
using Mnemo.Sync.Engine;
using Mnemo.Sync.Setup;
using Mnemo.Sync.State;
using Mnemo.Sync.Transports.GoogleDrive;
using Mnemo.Sync.Tests;

namespace Mnemo.Host.Tests.Sync;

public sealed class SyncPauseTests
{
    [Theory]
    [InlineData(SyncTransportFailure.QuotaExceeded, "storageFull", true)]
    [InlineData(SyncTransportFailure.TooLarge, "changesTooLarge", true)]
    [InlineData(SyncTransportFailure.Unauthorized, "signedOut", false)]
    public async Task A_refused_upload_pauses_and_only_the_slow_timer_tries_again_where_waiting_helps(
        SyncTransportFailure failure, string reason, bool slowTimerRetries)
    {
        var remote = new FakeSyncStore();
        var transport = new FakeSyncTransport(remote);
        await using var rig = new SyncRig(remote, transport: transport);
        await rig.CreateAsync();

        transport.FailPuts = failure;
        rig.Rows.Put("r1", """{"v":1}""");
        rig.Coordinator.SyncNow();
        var paused = await rig.SettleAsync();
        var runs = Runs(remote);
        rig.Time.Advance(SyncPlanner.RemoteInterval);
        rig.Coordinator.Nudge("online");
        await rig.SettleAsync();
        var runsAfterTimer = Runs(remote);
        rig.Time.Advance(SyncPlanner.FullInterval);
        await rig.SettleAsync();

        Assert.Equal(SyncWire.Paused, paused.State);
        Assert.Equal(reason, paused.Pause!.Reason);
        Assert.Equal(runs, runsAfterTimer);
        Assert.Equal(slowTimerRetries, Runs(remote) > runs);
    }

    [Fact]
    public async Task A_sign_in_after_signed_out_carries_on_by_itself()
    {
        var remote = new FakeSyncStore();
        var transport = new FakeSyncTransport(remote);
        await using var rig = new SyncRig(remote, transport: transport);
        await rig.CreateAsync();
        transport.FailPuts = SyncTransportFailure.Unauthorized;
        rig.Rows.Put("r1", """{"v":1}""");
        rig.Coordinator.SyncNow();
        await rig.SettleAsync();

        transport.FailPuts = null;
        rig.Coordinator.Connect();
        await rig.WaitForAsync(s => s.State != SyncWire.SigningIn);
        var resumed = await rig.SettleAsync();

        Assert.Equal(SyncWire.Idle, resumed.State);
        Assert.Contains(remote.Objects.Keys, n => n.EndsWith(".chg", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_refused_sign_in_on_google_drive_pauses_as_signed_out()
    {
        var handler = new FakeDriveHandler();
        var drive = new GoogleDriveTransport(new HttpClient(handler), new FakeTokenSource(), delay: (_, _) => Task.CompletedTask);
        await using var rig = new SyncRig(new FakeSyncStore(), transport: drive);
        await rig.CreateAsync();

        handler.Fail(200, HttpStatusCode.Unauthorized);
        rig.Rows.Put("r1", """{"v":1}""");
        rig.Coordinator.SyncNow();
        var paused = await rig.SettleAsync();

        Assert.Equal("signedOut", paused.Pause?.Reason);
        Assert.False(paused.Account.Connected);
    }

    [Fact]
    public async Task A_missing_key_ring_asks_for_the_passphrase_and_unlocking_keeps_the_state()
    {
        var remote = new FakeSyncStore();
        await using var rig = new SyncRig(remote);
        rig.Rows.Put("r1", """{"v":1}""");
        await rig.CreateAsync();
        var device = (await new SqliteSyncStateStore(rig.StatePath).LoadAsync(default))!.DeviceId;
        rig.Secrets.Values.TryRemove(SyncFiles.RingSecretKey, out _);

        rig.Coordinator.SyncNow();
        var paused = await rig.SettleAsync();
        var wrong = await Assert.ThrowsAsync<SyncRefusedException>(() => rig.Coordinator.ResolveAsync("unlock", "not the passphrase", false));
        await rig.Coordinator.ResolveAsync("unlock", SyncRig.Passphrase, false);
        var unlocked = await rig.SettleAsync();

        Assert.Equal(SyncWire.PassphraseNeeded, paused.Pause!.Reason);
        Assert.Equal("wrong_passphrase", wrong.Code);
        Assert.Equal(SyncWire.Idle, unlocked.State);
        Assert.Equal(device, (await new SqliteSyncStateStore(rig.StatePath).LoadAsync(default))!.DeviceId);
    }

    [Fact]
    public async Task A_removed_or_damaged_cloud_library_pauses_without_touching_this_device()
    {
        var remote = new FakeSyncStore();
        await using var rig = new SyncRig(remote);
        rig.Rows.Put("r1", """{"v":1}""");
        await rig.CreateAsync();
        var header = remote.Objects["library/00000001.json"];

        remote.Objects["library/00000001.json"] = "{\"format\":"u8.ToArray();
        rig.Coordinator.SyncNow();
        var damaged = await rig.SettleAsync();
        remote.Objects["library/00000001.json"] = header;
        rig.Coordinator.SyncNow();
        var repaired = await rig.SettleAsync();
        remote.Objects.Clear();
        rig.Coordinator.SyncNow();
        var missing = await rig.SettleAsync();

        Assert.Equal(SyncWire.CloudDamaged, damaged.Pause!.Reason);
        Assert.Equal(SyncWire.Idle, repaired.State);
        Assert.Equal(SyncWire.LibraryMissing, missing.Pause!.Reason);
        Assert.Equal(1, missing.Pause.LocalItems!["row"]);
        Assert.True(rig.Rows.Items.ContainsKey("r1"));
    }

    [Fact]
    public async Task A_mass_delete_waits_for_a_yes_that_counts_for_one_run_only()
    {
        var remote = new FakeSyncStore();
        await using var rig = new SyncRig(remote, engine: new SyncOptions(BulkDeleteMinimum: 2, BulkDeleteFraction: 0.2));
        for (var i = 0; i < 5; i++)
            rig.Rows.Put("r" + i, """{"v":1}""");
        await rig.CreateAsync();

        Clear(rig.Rows);
        rig.Coordinator.SyncNow();
        var paused = await rig.SettleAsync();
        var nothing = await Assert.ThrowsAsync<SyncRefusedException>(() => rig.Coordinator.ResolveAsync("becomeNewDevice", null, false));
        await rig.Coordinator.ResolveAsync("confirmDeletes", null, false);
        var confirmed = await rig.SettleAsync();
        for (var i = 0; i < 5; i++)
            rig.Rows.Put("s" + i, """{"v":1}""");
        rig.Coordinator.SyncNow();
        await rig.SettleAsync();
        Clear(rig.Rows);
        rig.Coordinator.SyncNow();
        var again = await rig.SettleAsync();

        Assert.Equal("bulkDelete", paused.Pause!.Reason);
        Assert.Equal("row", paused.Pause.Kind);
        Assert.Equal(5, paused.Pause.Count);
        Assert.Equal(5, paused.Pause.Total);
        Assert.Equal("nothing_to_resolve", nothing.Code);
        Assert.Equal(SyncWire.Idle, confirmed.State);
        Assert.Equal("bulkDelete", again.Pause?.Reason);
    }

    [Fact]
    public async Task A_confirmed_mass_delete_does_not_cover_another_kind()
    {
        var remote = new FakeSyncStore();
        await using var rig = new SyncRig(remote, engine: new SyncOptions(BulkDeleteMinimum: 2, BulkDeleteFraction: 0.2));
        for (var i = 0; i < 5; i++)
        {
            rig.Rows.Put("r" + i, """{"v":1}""");
            rig.Docs.Put("d" + i, """{"blocks":[]}""");
        }
        await rig.CreateAsync();
        Clear(rig.Rows);
        Clear(rig.Docs);

        rig.Coordinator.SyncNow();
        var rows = await rig.SettleAsync();
        await rig.Coordinator.ResolveAsync("confirmDeletes", null, false);
        var docs = await rig.SettleAsync();
        var sent = remote.Objects.Keys.Count(n => n.EndsWith(".chg", StringComparison.Ordinal));
        await rig.Coordinator.ResolveAsync("confirmDeletes", null, false);
        var done = await rig.SettleAsync();

        Assert.Equal("row", rows.Pause?.Kind);
        Assert.Equal("doc", docs.Pause?.Kind);
        Assert.Equal(5, docs.Pause?.Count);
        Assert.Equal(1, sent);
        Assert.Equal(SyncWire.Idle, done.State);
        Assert.Equal(10, rig.Config.LastRun!.Emitted);
    }

    [Fact]
    public async Task A_confirmed_mass_delete_does_not_cover_more_items_than_were_shown()
    {
        var remote = new FakeSyncStore();
        await using var rig = new SyncRig(remote, engine: new SyncOptions(BulkDeleteMinimum: 2, BulkDeleteFraction: 0.2));
        for (var i = 0; i < 10; i++)
            rig.Rows.Put("r" + i, """{"v":1}""");
        await rig.CreateAsync();
        for (var i = 0; i < 5; i++)
            rig.Rows.Remove("r" + i);
        rig.Coordinator.SyncNow();
        await rig.SettleAsync();

        Clear(rig.Rows);
        await rig.Coordinator.ResolveAsync("confirmDeletes", null, false);
        var more = await rig.SettleAsync();
        await rig.Coordinator.ResolveAsync("confirmDeletes", null, false);
        var done = await rig.SettleAsync();

        Assert.Equal("bulkDelete", more.Pause?.Reason);
        Assert.Equal(10, more.Pause?.Count);
        Assert.Equal(SyncWire.Idle, done.State);
    }

    [Fact]
    public async Task A_restart_asks_again_before_a_mass_delete_is_confirmed()
    {
        var remote = new FakeSyncStore();
        var options = new SyncOptions(BulkDeleteMinimum: 2, BulkDeleteFraction: 0.2);
        await using var first = new SyncRig(remote, engine: options);
        for (var i = 0; i < 5; i++)
            first.Rows.Put("r" + i, """{"v":1}""");
        await first.CreateAsync();
        Clear(first.Rows);
        first.Coordinator.SyncNow();
        await first.SettleAsync();
        await first.Coordinator.StopAsync(default);
        await first.Coordinator.DisposeAsync();

        await using var second = new SyncRig(remote, directory: first.Directory, engine: options);
        second.Secrets.Values[SyncFiles.RingSecretKey] = first.Secrets.Values[SyncFiles.RingSecretKey];
        await second.StartAsync();
        var asked = await second.SettleAsync();
        await second.Coordinator.ResolveAsync("confirmDeletes", null, false);
        var done = await second.SettleAsync();

        Assert.Equal("bulkDelete", asked.Pause?.Reason);
        Assert.Equal(5, asked.Pause?.Count);
        Assert.Equal(SyncWire.Idle, done.State);
    }

    [Fact]
    public async Task A_copied_profile_pauses_and_becomes_a_new_device_on_request()
    {
        var remote = new FakeSyncStore();
        await using var original = new SyncRig(remote);
        original.Rows.Put("r1", """{"v":1}""");
        await original.CreateAsync();
        await using var copy = new SyncRig(remote);
        Directory.CreateDirectory(copy.Directory);
        File.Copy(original.StatePath, copy.StatePath);
        copy.Secrets.Values[SyncFiles.RingSecretKey] = original.Secrets.Values[SyncFiles.RingSecretKey];
        new SyncConfigStore(copy.Directory).Save(original.Config);
        copy.Rows.Put("r1", """{"v":1}""");
        original.Rows.Put("r2", """{"v":2}""");
        original.Coordinator.SyncNow();
        await original.SettleAsync();

        await copy.StartAsync();
        var paused = await copy.SettleAsync();
        await copy.Coordinator.ResolveAsync("becomeNewDevice", null, false);
        var renewed = await copy.SettleAsync();

        var originalId = (await new SqliteSyncStateStore(original.StatePath).LoadAsync(default))!.DeviceId;
        var copyId = (await new SqliteSyncStateStore(copy.StatePath).LoadAsync(default))!.DeviceId;
        Assert.Equal("deviceIdentityConflict", paused.Pause?.Reason);
        Assert.Equal(SyncWire.Idle, renewed.State);
        Assert.NotEqual(originalId, copyId);
        Assert.True(copy.Rows.Items.ContainsKey("r2"));
    }

    [Fact]
    public async Task A_failing_store_is_retried_after_a_wait_and_says_the_problem_is_on_this_device()
    {
        var remote = new FakeSyncStore();
        var failing = new ThrowingAdapter();
        await using var rig = new SyncRig(remote, extra: failing);
        await rig.CreateAsync();

        failing.Error = new Microsoft.Data.Sqlite.SqliteException("disk I/O error", 10);
        rig.Coordinator.SyncNow();
        var retrying = await rig.SettleAsync();
        failing.Error = null;
        rig.Time.Advance(TimeSpan.FromSeconds(30));
        var recovered = await rig.SettleAsync();

        Assert.Equal(SyncWire.Retrying, retrying.State);
        Assert.Equal("internal", retrying.Error!.Code);
        Assert.Equal(rig.Time.GetUtcNow(), retrying.NextRetryAt);
        Assert.Equal(SyncWire.Idle, recovered.State);
        Assert.Contains(rig.Logger.Errors, e => e.Contains("disk I/O error", StringComparison.Ordinal));
    }

    private sealed class ThrowingAdapter : ISyncEntityAdapter
    {
        public Exception? Error { get; set; }

        public string Kind => "boom";

        public int SchemaVersion => 1;

        public int Tier => 5;

        public Task<IReadOnlyList<SyncEntity>> ScanAsync(CancellationToken cancellationToken) =>
            Error is { } error ? throw error : Task.FromResult<IReadOnlyList<SyncEntity>>(Array.Empty<SyncEntity>());

        public Task<SyncApplyResult> ApplyAsync(string entityId, string? body, string? expectedLocalBody, CancellationToken cancellationToken) =>
            Task.FromResult(new SyncApplyResult(SyncApplyStatus.Applied, body));

        public string Merge(SyncMergeInput input) => input.RemoteBody;
    }

    private static void Clear(MemoryAdapter items)
    {
        foreach (var id in items.Items.Keys.ToList())
            items.Remove(id);
    }

    private static long Runs(FakeSyncStore remote) => remote.ListCalls;
}
