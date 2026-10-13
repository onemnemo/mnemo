using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Trash;
using Mnemo.Infrastructure.Services.Trash;
using Mnemo.Infrastructure.Tests.Widgets;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Trash;

public sealed class TrashExtraJsonTests
{
    private const string Extra = """{"futureField":[1,2]}""";

    [Fact]
    public async Task An_unknown_field_survives_the_entry_changing_state()
    {
        await using var h = new TrashTestHarness();
        var now = DateTimeOffset.UtcNow;
        await h.Store.InsertAsync(new TrashEntry
        {
            Id = "e1",
            Kind = TrashTestHarness.NoteKind,
            ItemId = "n1",
            Title = "Note",
            BatchId = "b1",
            State = TrashEntryState.Prepared,
            DeletedAt = now,
            ExpiresAt = now.AddDays(30),
        });
        await h.Database.ExecuteAsync(
            "UPDATE TrashEntries SET ExtraJson = $extra WHERE Id = 'e1';",
            cmd => cmd.Parameters.AddWithValue("$extra", Extra),
            CancellationToken.None);

        await h.Store.SetStateAsync("e1", TrashEntryState.Held);

        var rows = await h.Database.QueryAsync(
            "SELECT ExtraJson FROM TrashEntries WHERE Id = 'e1';",
            null,
            r => r.GetString(0),
            CancellationToken.None);
        Assert.Equal(Extra, Assert.Single(rows));
        Assert.Equal(TrashEntryState.Held, (await h.Store.GetAsync("e1"))!.State);
    }

    [Fact]
    public async Task A_ledger_created_before_the_column_gains_it_and_keeps_its_rows()
    {
        var path = Path.Combine(Path.GetTempPath(), $"mnemo_trash_extra_{Guid.NewGuid():N}.db");
        try
        {
            await using (var conn = new SqliteConnection($"Data Source={path}"))
            {
                await conn.OpenAsync();
                await using var cmd = conn.CreateCommand();
                cmd.CommandText = """
                    CREATE TABLE TrashEntries (
                        Id TEXT PRIMARY KEY, Kind TEXT NOT NULL, ItemId TEXT NOT NULL, Title TEXT NOT NULL,
                        Origin TEXT NULL, ContainedCount INTEGER NOT NULL DEFAULT 0, BatchId TEXT NOT NULL,
                        State TEXT NOT NULL, DeletedAt TEXT NOT NULL, ExpiresAt TEXT NOT NULL
                    );
                    INSERT INTO TrashEntries VALUES ('e1', 'note', 'n1', 'Old', NULL, 0, 'b1', 'held', '2026-01-01T00:00:00.0000000Z', '2026-02-01T00:00:00.0000000Z');
                    """;
                await cmd.ExecuteNonQueryAsync();
            }

            await using var database = new TrashDatabase(new TestLogger(), path);
            var store = new TrashStore(database);
            await database.InitializeAsync();
            await database.InitializeAsync();

            var columns = await database.QueryAsync(
                "SELECT name FROM pragma_table_info('TrashEntries');", null, r => r.GetString(0), CancellationToken.None);
            Assert.Contains("ExtraJson", columns);
            Assert.Equal("Old", (await store.GetAsync("e1"))!.Title);
        }
        finally
        {
            SqliteTestPools.ClearPoolFor(path);
            foreach (var suffix in new[] { "", "-wal", "-shm" })
            {
                try { File.Delete(path + suffix); }
                catch { /* best effort */ }
            }
        }
    }

    [Fact]
    public async Task Two_instances_opening_an_old_ledger_at_once_both_succeed()
    {
        var path = Path.Combine(Path.GetTempPath(), $"mnemo_trash_race_{Guid.NewGuid():N}.db");
        try
        {
            await using (var conn = new SqliteConnection($"Data Source={path}"))
            {
                await conn.OpenAsync();
                await using var cmd = conn.CreateCommand();
                cmd.CommandText = """
                    CREATE TABLE TrashEntries (
                        Id TEXT PRIMARY KEY, Kind TEXT NOT NULL, ItemId TEXT NOT NULL, Title TEXT NOT NULL,
                        Origin TEXT NULL, ContainedCount INTEGER NOT NULL DEFAULT 0, BatchId TEXT NOT NULL,
                        State TEXT NOT NULL, DeletedAt TEXT NOT NULL, ExpiresAt TEXT NOT NULL
                    );
                    """;
                await cmd.ExecuteNonQueryAsync();
            }

            await using var first = new TrashDatabase(new TestLogger(), path);
            await using var second = new TrashDatabase(new TestLogger(), path);
            await Task.WhenAll(first.InitializeAsync(), second.InitializeAsync());

            var columns = await first.QueryAsync(
                "SELECT name FROM pragma_table_info('TrashEntries');", null, r => r.GetString(0), CancellationToken.None);
            Assert.Contains("ExtraJson", columns);
        }
        finally
        {
            SqliteTestPools.ClearPoolFor(path);
            foreach (var suffix in new[] { "", "-wal", "-shm" })
            {
                try { File.Delete(path + suffix); }
                catch { /* best effort */ }
            }
        }
    }
}
