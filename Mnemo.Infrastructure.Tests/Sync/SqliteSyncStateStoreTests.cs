using Microsoft.Data.Sqlite;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.State;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class SqliteSyncStateStoreTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "mnemo_sync_state_" + Guid.NewGuid().ToString("N"));

    public SqliteSyncStateStoreTests()
    {
        Directory.CreateDirectory(_dir);
    }

    public void Dispose()
    {
        Directory.Delete(_dir, recursive: true);
    }

    private string Path1 => Path.Combine(_dir, "sync.db");

    private static SyncRecord Record(string id, string hlc) =>
        new("row", id, hlc, new Dictionary<string, long> { ["d"] = 1 }, 1, false, "{\"a\":1}");

    [Fact]
    public async Task A_fresh_file_has_no_state()
    {
        Assert.Null(await new SqliteSyncStateStore(Path1).LoadAsync(default));
    }

    [Fact]
    public async Task Entities_to_read_again_survive_a_restart()
    {
        var state = new SyncState { DeviceId = "dev" };
        state.RescanIds.Add("row/r1");
        state.RescanIds.Add("flashcard-review-day/c1/2026-10-24");

        await new SqliteSyncStateStore(Path1).SaveAsync(state, default);
        var loaded = await new SqliteSyncStateStore(Path1).LoadAsync(default);

        Assert.Equal(state.RescanIds.Order(StringComparer.Ordinal), loaded!.RescanIds.Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task State_survives_a_restart()
    {
        var state = new SyncState { DeviceId = "dev", NextSeq = 4, LibraryId = "lib", PinnedLibraryVersion = 2, ClockWall = 99, ClockCounter = 3 };
        state.Cursors["other"] = 7;
        state.Quarantined["bad"] = "tampered";
        state.Applying = "row/r1";
        var record = Record("r1", Hlc.Format(5, 0, "d"));
        state.Entities["row/r1"] = new EntityState { Kind = "row", Id = "r1", Heads = { record }, Body = "{\"a\":1}", Hash = "h" };
        state.DirtyEntities.Add("row/r1");
        state.Outbox.Add(new OutboxItem { Seq = 3, Bytes = new byte[] { 1, 2, 3 }, Hash = "oh" });
        state.Pending.Add(Record("r2", Hlc.Format(6, 0, "d")));
        await new SqliteSyncStateStore(Path1).SaveAsync(state, default);

        var loaded = await new SqliteSyncStateStore(Path1).LoadAsync(default);

        Assert.NotNull(loaded);
        Assert.Equal("dev", loaded!.DeviceId);
        Assert.Equal(4, loaded.NextSeq);
        Assert.Equal("lib", loaded.LibraryId);
        Assert.Equal(2, loaded.PinnedLibraryVersion);
        Assert.Equal(99, loaded.ClockWall);
        Assert.Equal(7, loaded.Cursors["other"]);
        Assert.Equal("tampered", loaded.Quarantined["bad"]);
        Assert.Equal("row/r1", loaded.Applying);
        Assert.Equal("{\"a\":1}", loaded.Entities["row/r1"].Body);
        Assert.Single(loaded.Entities["row/r1"].Heads);
        Assert.Equal(new byte[] { 1, 2, 3 }, loaded.Outbox.Single().Bytes);
        Assert.Equal("r2", loaded.Pending.Single().EntityId);
    }

    [Fact]
    public async Task A_save_writes_only_the_entities_that_changed()
    {
        var store = new SqliteSyncStateStore(Path1);
        var state = new SyncState { DeviceId = "dev" };
        for (var i = 0; i < 3; i++)
        {
            state.Entities["row/r" + i] = new EntityState { Kind = "row", Id = "r" + i, Body = "{}", Hash = "h" + i };
            state.DirtyEntities.Add("row/r" + i);
        }
        await store.SaveAsync(state, default);

        state.Entities["row/r1"].Body = "{\"changed\":true}";
        state.Entities["row/r0"].Body = "{\"not saved\":true}";
        state.DirtyEntities.Add("row/r1");
        await store.SaveAsync(state, default);

        var loaded = await new SqliteSyncStateStore(Path1).LoadAsync(default);
        Assert.Equal("{\"changed\":true}", loaded!.Entities["row/r1"].Body);
        Assert.Equal("{}", loaded.Entities["row/r0"].Body);
    }

    [Fact]
    public async Task Outbox_and_pending_rows_follow_the_lists_when_items_leave()
    {
        var store = new SqliteSyncStateStore(Path1);
        var state = new SyncState { DeviceId = "dev" };
        state.Outbox.Add(new OutboxItem { Seq = 1, Bytes = new byte[] { 1 }, Hash = "a" });
        state.Outbox.Add(new OutboxItem { Seq = 2, Bytes = new byte[] { 2 }, Hash = "b" });
        state.Pending.Add(Record("p1", Hlc.Format(1, 0, "d")));
        state.Pending.Add(Record("p2", Hlc.Format(2, 0, "d")));
        await store.SaveAsync(state, default);

        state.Outbox.RemoveAt(0);
        state.Pending.RemoveAt(0);
        await store.SaveAsync(state, default);

        var loaded = await new SqliteSyncStateStore(Path1).LoadAsync(default);
        Assert.Equal(2, loaded!.Outbox.Single().Seq);
        Assert.Equal("p2", loaded.Pending.Single().EntityId);
    }

    [Fact]
    public async Task Asset_bookkeeping_survives_a_restart()
    {
        var store = new SqliteSyncStateStore(Path1);
        var state = new SyncState { DeviceId = "dev", BlobSeedDone = true };
        state.Outbox.Add(new OutboxItem { Seq = 1, Bytes = new byte[] { 1 }, Hash = "a", Blobs = { "x.png", "y.png" } });
        state.Want("w.png", new WantedBlob { Attempts = 2, NextTryMs = 99 });
        state.Want("v.png", new WantedBlob());
        state.MarkUploaded("u.png");
        state.MarkUnsent("s.png");
        state.MarkUnsent("gone.png");
        await store.SaveAsync(state, default);

        state.Unwant("v.png");
        state.DropUnsent("gone.png");
        await store.SaveAsync(state, default);
        var loaded = await new SqliteSyncStateStore(Path1).LoadAsync(default);

        Assert.Equal(new[] { "x.png", "y.png" }, loaded!.Outbox.Single().Blobs);
        var wanted = Assert.Single(loaded.WantedBlobs);
        Assert.Equal("w.png", wanted.Key);
        Assert.Equal(2, wanted.Value.Attempts);
        Assert.Equal(99, wanted.Value.NextTryMs);
        Assert.Equal(new[] { "u.png" }, loaded.UploadedBlobs);
        Assert.Equal(new[] { "s.png" }, loaded.UnsentBlobs);
        Assert.True(loaded.BlobSeedDone);
    }

    [Fact]
    public async Task A_save_writes_only_the_asset_names_that_changed()
    {
        var store = new SqliteSyncStateStore(Path1);
        var state = new SyncState { DeviceId = "dev" };
        state.Want("a.png", new WantedBlob());
        state.Want("b.png", new WantedBlob());
        await store.SaveAsync(state, default);

        state.WantedBlobs["a.png"] = new WantedBlob { Attempts = 9 };
        state.Want("b.png", new WantedBlob { Attempts = 3 });
        await store.SaveAsync(state, default);

        var loaded = await new SqliteSyncStateStore(Path1).LoadAsync(default);
        Assert.Equal(0, loaded!.WantedBlobs["a.png"].Attempts);
        Assert.Equal(3, loaded.WantedBlobs["b.png"].Attempts);
        Assert.Empty(state.DirtyBlobs);
    }

    [Fact]
    public async Task A_file_from_before_outbox_assets_still_loads()
    {
        await using (var connection = new SqliteConnection($"Data Source={Path1};Pooling=False"))
        {
            await connection.OpenAsync();
            await using var command = connection.CreateCommand();
            command.CommandText = """
                CREATE TABLE sync_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
                CREATE TABLE sync_outbox (seq INTEGER PRIMARY KEY, bytes BLOB NOT NULL, hash TEXT NOT NULL);
                INSERT INTO sync_meta (key, value) VALUES ('deviceId', 'dev');
                INSERT INTO sync_outbox (seq, bytes, hash) VALUES (1, x'01', 'a');
                """;
            await command.ExecuteNonQueryAsync();
        }

        var store = new SqliteSyncStateStore(Path1);
        var loaded = await store.LoadAsync(default);

        Assert.Empty(loaded!.Outbox.Single().Blobs);
        Assert.Empty(loaded.WantedBlobs);
        loaded.Outbox.Add(new OutboxItem { Seq = 2, Bytes = new byte[] { 2 }, Hash = "b", Blobs = { "z.png" } });
        await store.SaveAsync(loaded, default);
        Assert.Equal(new[] { "z.png" }, (await new SqliteSyncStateStore(Path1).LoadAsync(default))!.Outbox.Last().Blobs);
    }
}
