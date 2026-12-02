using System.Diagnostics;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Xunit.Abstractions;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>
/// <c>DatabaseStore.RepairAsync</c> on temp files with the real note store: it puts back what a
/// restored backup or a failed participant left wrong, and writes nothing when nothing is wrong.
/// </summary>
public sealed class DatabaseRepairTests(ITestOutputHelper output)
{
    private const string FlagKey = "databases_repair_needed";

    private static Block DatabaseBlock(string databaseId) => new()
    {
        Type = BlockType.Database,
        Payload = new DatabasePayload(databaseId),
        Spans = [InlineSpan.Plain(string.Empty)],
    };

    private static Note HostWith(string id, params Block[] blocks)
    {
        var note = NewNote(id, "Host");
        note.Blocks = [.. blocks];
        return note;
    }

    private static List<NewRow> RowsWithEmoji(int count, string prefix)
    {
        var rows = NewRows(count, prefix);
        foreach (var row in rows)
            row.Note.Emoji = "star";
        return rows;
    }

    private static async Task SetFlagAsync(NoteStoreKit kit) =>
        await kit.ExecAsync("INSERT INTO Storage (Key, Value) VALUES ($key, 'true') ON CONFLICT(Key) DO UPDATE SET Value = 'true'", ("$key", FlagKey));

    private static async Task<bool> FlagSetAsync(NoteStoreKit kit) =>
        await kit.ScalarAsync("SELECT COUNT(*) FROM Storage WHERE Key = $key", ("$key", FlagKey)) == 1;

    /// <summary>Counts every write to the database tables and to the storage table from now on.</summary>
    private static async Task CountWritesAsync(NoteStoreKit kit)
    {
        await kit.ExecAsync("CREATE TABLE Writes (N INTEGER NOT NULL)");
        foreach (var table in new[] { "Databases", "DatabaseRows", "Storage" })
        {
            foreach (var verb in new[] { "INSERT", "UPDATE", "DELETE" })
                await kit.ExecAsync($"CREATE TRIGGER Count{verb}{table} AFTER {verb} ON {table} BEGIN INSERT INTO Writes VALUES (1); END");
        }
    }

    private static Task<long> WritesAsync(NoteStoreKit kit) => kit.ScalarAsync("SELECT COUNT(*) FROM Writes");

    private static async Task<List<(string Id, string Title, string? Emoji, string? Created, string? Modified)>> ProjectionsAsync(NoteStoreKit kit)
    {
        await using var connection = new SqliteConnection($"Data Source={kit.DatabasePath}");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT NoteId, Title, Emoji, CreatedAt, ModifiedAt FROM DatabaseRows ORDER BY NoteId";
        var all = new List<(string, string, string?, string?, string?)>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            all.Add((
                reader.GetString(0),
                reader.GetString(1),
                reader.IsDBNull(2) ? null : reader.GetString(2),
                reader.IsDBNull(3) ? null : reader.GetString(3),
                reader.IsDBNull(4) ? null : reader.GetString(4)));
        }

        return all;
    }

    [Fact]
    public async Task Repair_puts_back_wrong_flags_and_stale_projections_and_clears_the_flag()
    {
        await using var kit = new NoteStoreKit();
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostWith("host-1", DatabaseBlock("db-1")), RowsWithEmoji(3, "a"))).IsSuccess);
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("ignored", "db-2"), HostWith("host-2"), NewRows(2, "b"))).IsSuccess);
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("ignored", "db-3"), HostWith("host-3", DatabaseBlock("db-3")), NewRows(1, "c"))).IsSuccess);
        var correct = await ProjectionsAsync(kit);
        Assert.Equal(1, await kit.ScalarAsync("SELECT InHostBody FROM Databases WHERE Id = 'db-1'"));
        Assert.Equal(0, await kit.ScalarAsync("SELECT InHostBody FROM Databases WHERE Id = 'db-2'"));

        // db-1 reads not in its body, db-2 reads in it; db-3 keeps the right value but loses its host note.
        await kit.ExecAsync("UPDATE Databases SET InHostBody = 0 WHERE Id = 'db-1'");
        await kit.ExecAsync("UPDATE Databases SET InHostBody = 1 WHERE Id = 'db-2'");
        await kit.ExecAsync("DELETE FROM Storage WHERE Key = 'note_host-3'");
        await kit.ExecAsync("UPDATE DatabaseRows SET Title = 'stale' WHERE NoteId = 'a-0'");
        await kit.ExecAsync("UPDATE DatabaseRows SET Emoji = NULL WHERE NoteId = 'a-1'");
        await kit.ExecAsync("UPDATE DatabaseRows SET ModifiedAt = '2001-01-01T00:00:00.0000000+00:00', CreatedAt = '2001-01-01T00:00:00.0000000+00:00' WHERE NoteId = 'b-0'");
        await kit.ExecAsync("DELETE FROM Storage WHERE Key = 'note_b-1'");
        await SetFlagAsync(kit);

        await kit.Databases.RepairAsync();

        Assert.Equal(1, await kit.ScalarAsync("SELECT InHostBody FROM Databases WHERE Id = 'db-1'"));
        Assert.Equal(0, await kit.ScalarAsync("SELECT InHostBody FROM Databases WHERE Id = 'db-2'"));
        Assert.Equal(1, await kit.ScalarAsync("SELECT COUNT(*) FROM Databases WHERE Id = 'db-3'"));
        Assert.Equal(1, await kit.ScalarAsync("SELECT InHostBody FROM Databases WHERE Id = 'db-3'"));
        var repaired = await ProjectionsAsync(kit);
        Assert.Equal(correct.Count, repaired.Count);
        foreach (var (id, title, emoji, created, modified) in correct)
        {
            var now = repaired.Single(p => p.Id == id);
            if (id == "b-1")
            {
                Assert.Null(now.Created);
                Assert.Null(now.Modified);
                continue;
            }

            Assert.Equal((title, emoji, created, modified), (now.Title, now.Emoji, now.Created, now.Modified));
        }

        Assert.False(await FlagSetAsync(kit));
        Assert.Empty(kit.Logger.Errors);
    }

    [Fact]
    public async Task A_second_run_writes_nothing()
    {
        await using var kit = new NoteStoreKit();
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostWith("host-1", DatabaseBlock("db-1")), NewRows(3, "a"))).IsSuccess);
        await kit.ExecAsync("UPDATE Databases SET InHostBody = 0");
        await kit.ExecAsync("UPDATE DatabaseRows SET Title = 'stale'");
        await kit.Databases.RepairAsync();
        await CountWritesAsync(kit);

        await kit.Databases.RepairAsync();

        Assert.Equal(0, await WritesAsync(kit));
    }

    [Fact]
    public async Task A_row_note_with_malformed_json_is_skipped_and_the_rest_are_repaired()
    {
        await using var kit = new NoteStoreKit();
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostWith("host-1", DatabaseBlock("db-1")), NewRows(3, "a"))).IsSuccess);
        var correct = await ProjectionsAsync(kit);
        await kit.ExecAsync("UPDATE DatabaseRows SET Title = 'stale'");
        await kit.ExecAsync("UPDATE Storage SET Value = '{bad' WHERE Key = 'note_a-1'");
        await SetFlagAsync(kit);

        await kit.Databases.RepairAsync();

        var after = await ProjectionsAsync(kit);
        Assert.Equal(correct.Single(p => p.Id == "a-0"), after.Single(p => p.Id == "a-0"));
        Assert.Equal(correct.Single(p => p.Id == "a-2"), after.Single(p => p.Id == "a-2"));
        Assert.Equal("stale", after.Single(p => p.Id == "a-1").Title);
        Assert.Equal(correct.Single(p => p.Id == "a-1").Modified, after.Single(p => p.Id == "a-1").Modified);
        Assert.False(await FlagSetAsync(kit));
        Assert.Empty(kit.Logger.Errors);
    }

    [Fact]
    public async Task Odd_stored_times_and_an_unreadable_host_settle_in_one_run()
    {
        await using var kit = new NoteStoreKit();
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostWith("host-1", DatabaseBlock("db-1")), NewRows(4, "t"))).IsSuccess);
        await kit.ExecAsync("UPDATE Storage SET Value = '{\"NoteId\":\"t-0\",\"Title\":\"Offset\",\"CreatedAt\":\"2026-01-01T10:00:00+02:00\",\"ModifiedAt\":\"2026-01-01T10:00:00+02:00\"}' WHERE Key = 'note_t-0'");
        await kit.ExecAsync("UPDATE Storage SET Value = '{\"NoteId\":\"t-1\",\"Title\":\"Bare\",\"CreatedAt\":\"2026-01-01T10:00:00\",\"ModifiedAt\":\"2026-01-01T10:00:00\"}' WHERE Key = 'note_t-1'");
        await kit.ExecAsync("UPDATE Storage SET Value = '{\"NoteId\":\"t-2\",\"Title\":\"Missing\"}' WHERE Key = 'note_t-2'");
        await kit.ExecAsync("UPDATE Storage SET Value = '{\"NoteId\":\"t-3\",\"Title\":\"Bad time\",\"CreatedAt\":\"not a time\",\"ModifiedAt\":\"not a time\"}' WHERE Key = 'note_t-3'");
        await kit.ExecAsync("UPDATE Storage SET Value = '{\"NoteId\":\"host-1\",\"Blocks\":5}' WHERE Key = 'note_host-1'");

        await kit.Databases.RepairAsync();
        await CountWritesAsync(kit);
        await kit.Databases.RepairAsync();

        Assert.Equal(0, await WritesAsync(kit));
        Assert.Empty(kit.Logger.Errors);
    }

    [Fact]
    public async Task A_clean_file_with_no_flag_is_left_untouched()
    {
        await using var kit = new NoteStoreKit();
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostWith("host-1", DatabaseBlock("db-1")), NewRows(3, "a"))).IsSuccess);
        await CountWritesAsync(kit);

        await kit.Databases.RepairAsync();

        Assert.Equal(0, await WritesAsync(kit));
    }

    [Fact]
    public async Task With_no_databases_it_reads_once_and_writes_nothing()
    {
        await using var kit = new NoteStoreKit();
        await kit.Databases.InitializeAsync();
        await kit.Notes.PutAsync(NewNote("plain"));
        await SetFlagAsync(kit);
        await CountWritesAsync(kit);

        await kit.Databases.RepairAsync();

        Assert.Equal(0, await WritesAsync(kit));
        Assert.Empty(kit.Logger.Errors);
    }

    [Fact]
    public async Task Cancelling_stops_between_batches_and_keeps_the_finished_ones()
    {
        await using var kit = new NoteStoreKit();
        const int rows = 1_200;
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostWith("host-1", DatabaseBlock("db-1")), NewRows(rows, "r"))).IsSuccess);
        var correct = await ProjectionsAsync(kit);
        await kit.ExecAsync("UPDATE DatabaseRows SET Title = 'stale'");
        await SetFlagAsync(kit);
        using var cts = new CancellationTokenSource();
        // One database, then the first batch of rows: cancel once that batch has committed.
        var progress = new SynchronousProgress(looked =>
        {
            if (looked == 1 + DatabaseStoreBatch)
                cts.Cancel();
        });

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => kit.Databases.RepairAsync(progress, cts.Token));

        var after = await ProjectionsAsync(kit);
        var fixedRows = after.Count(p => p.Title != "stale");
        Assert.Equal(DatabaseStoreBatch, fixedRows);
        Assert.Equal(correct.Take(DatabaseStoreBatch), after.Take(DatabaseStoreBatch));
        Assert.True(await FlagSetAsync(kit));

        await kit.Databases.RepairAsync();

        Assert.Equal(correct, await ProjectionsAsync(kit));
        Assert.False(await FlagSetAsync(kit));
    }

    private const int DatabaseStoreBatch = Mnemo.Infrastructure.Services.Databases.Persistence.DatabaseStore.RepairBatchSize;

    [Fact]
    public async Task Ten_thousand_rows_with_a_thousand_stale_projections()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host", folderId: "f"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, [])).IsSuccess);
        Assert.True((await kit.Databases.CreateRowsAsync("db-1", NewRows(10_000), null)).IsSuccess);
        var correct = await ProjectionsAsync(kit);
        await kit.ExecAsync("UPDATE DatabaseRows SET Title = 'stale' WHERE NoteId IN (SELECT NoteId FROM DatabaseRows ORDER BY NoteId LIMIT 1000)");
        Assert.Equal(1_000, await kit.ScalarAsync("SELECT COUNT(*) FROM DatabaseRows WHERE Title = 'stale'"));
        await kit.ExecAsync("CREATE TABLE RowWrites (N INTEGER NOT NULL)");
        await kit.ExecAsync("CREATE TRIGGER CountRowWrites AFTER UPDATE ON DatabaseRows BEGIN INSERT INTO RowWrites VALUES (1); END");

        var dirty = Stopwatch.StartNew();
        await kit.Databases.RepairAsync();
        dirty.Stop();
        var dirtyWrites = await kit.ScalarAsync("SELECT COUNT(*) FROM RowWrites");
        var staleLeft = await kit.ScalarAsync("SELECT COUNT(*) FROM DatabaseRows WHERE Title = 'stale'");
        Assert.Equal(correct, await ProjectionsAsync(kit));

        var clean = Stopwatch.StartNew();
        await kit.Databases.RepairAsync();
        clean.Stop();
        var cleanWrites = await kit.ScalarAsync("SELECT COUNT(*) FROM RowWrites") - dirtyWrites;

        output.WriteLine($"Dirty run, 10,000 rows with 1,000 stale: {dirty.Elapsed.TotalMilliseconds:F0} ms, {dirtyWrites} row updates, {staleLeft} stale left, projections equal to the original");
        output.WriteLine($"Clean run, 10,000 rows: {clean.Elapsed.TotalMilliseconds:F0} ms, {cleanWrites} row updates");
        Assert.Equal(1_000, dirtyWrites);
        Assert.Equal(0, staleLeft);
        Assert.Equal(0, cleanWrites);
    }

    private sealed class SynchronousProgress(Action<int> report) : IProgress<int>
    {
        public void Report(int value) => report(value);
    }
}
