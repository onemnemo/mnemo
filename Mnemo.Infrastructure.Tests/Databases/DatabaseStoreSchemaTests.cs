using System.Text;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;
using Mnemo.Infrastructure.Storage;
using Mnemo.Infrastructure.Tests.Flashcards;
using Mnemo.Infrastructure.Tests.Notes;
using Mnemo.Infrastructure.Tests.Widgets;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

public sealed class DatabaseStoreSchemaTests
{
    private static readonly string[] DatabaseTables = ["DatabaseRows", "DatabaseSchemaVersion", "Databases"];

    private static async Task<List<string>> TablesAsync(string path)
    {
        await using var connection = new SqliteConnection($"Data Source={path}");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL%' ORDER BY name";
        var tables = new List<string>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            tables.Add(reader.GetString(0));
        return tables;
    }

    /// <summary>
    /// Every row of every table outside the database tables as one string for a before and after comparison.
    /// </summary>
    private static async Task<string> SnapshotAsync(string path)
    {
        var snapshot = new StringBuilder();
        await using var connection = new SqliteConnection($"Data Source={path}");
        await connection.OpenAsync();
        foreach (var table in await TablesAsync(path))
        {
            if (table is "Databases" or "DatabaseRows" or "DatabaseSchemaVersion")
                continue;

            snapshot.Append('#').Append(table).Append('\n');
            await using var cmd = connection.CreateCommand();
            cmd.CommandText = $"SELECT * FROM \"{table}\" ";
            await using var reader = await cmd.ExecuteReaderAsync();
            while (await reader.ReadAsync())
            {
                for (var i = 0; i < reader.FieldCount; i++)
                    snapshot.Append(reader.IsDBNull(i) ? "<null>" : Convert.ToString(reader.GetValue(i), System.Globalization.CultureInfo.InvariantCulture)).Append('|');
                snapshot.Append('\n');
            }
        }

        return snapshot.ToString();
    }

    [Fact]
    public async Task A_fresh_file_gets_three_tables_and_version_one()
    {
        await using var kit = new NoteStoreKit();

        await kit.Databases.InitializeAsync();

        var tables = await TablesAsync(kit.DatabasePath);
        Assert.All(DatabaseTables, table => Assert.Contains(table, tables));
        Assert.Equal("1", await kit.TextAsync("SELECT MAX(Version) FROM DatabaseSchemaVersion"));
        Assert.Equal("1", await kit.TextAsync("SELECT COUNT(*) FROM DatabaseSchemaVersion"));
        Assert.Equal("2026-12-02T08:00:00.0000000+00:00", await kit.TextAsync("SELECT AppliedAt FROM DatabaseSchemaVersion"));
        Assert.Equal("0", await kit.TextAsync("SELECT COUNT(*) FROM Databases"));
    }

    [Fact]
    public async Task Opening_twice_changes_nothing()
    {
        await using var kit = new NoteStoreKit();
        await kit.Databases.InitializeAsync();
        await kit.Databases.InitializeAsync();
        kit.Time.Advance(TimeSpan.FromDays(3));

        var second = new DatabaseStore(kit.Notes, kit.Logger, kit.Time);
        await second.InitializeAsync();

        Assert.Equal("1", await kit.TextAsync("SELECT COUNT(*) FROM DatabaseSchemaVersion"));
        Assert.Equal("2026-12-02T08:00:00.0000000+00:00", await kit.TextAsync("SELECT AppliedAt FROM DatabaseSchemaVersion"));
        Assert.Equal(DatabaseTables.Length, (await TablesAsync(kit.DatabasePath)).Count(t => DatabaseTables.Contains(t)));
    }

    [Fact]
    public async Task Several_callers_opening_at_once_all_succeed()
    {
        await using var kit = new NoteStoreKit();

        await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => kit.Databases.InitializeAsync()));

        Assert.Equal("1", await kit.TextAsync("SELECT COUNT(*) FROM DatabaseSchemaVersion"));
    }

    [Fact]
    public async Task A_file_with_notes_flashcards_and_mind_maps_gains_the_tables_and_nothing_else_changes()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("n1", "A note"));
        await kit.Notes.PutAsync(NewNote("n2", "Another"));
        await SeedFlashcardsAndMapAsync(kit.DatabasePath);
        var before = await SnapshotAsync(kit.DatabasePath);
        var tablesBefore = await TablesAsync(kit.DatabasePath);
        Assert.DoesNotContain("Databases", tablesBefore);
        Assert.Contains("FlashcardDecks", tablesBefore);
        Assert.Contains("Mindmaps", tablesBefore);

        await kit.Databases.InitializeAsync();

        var tablesAfter = await TablesAsync(kit.DatabasePath);
        Assert.Equal(DatabaseTables.Order(), tablesAfter.Except(tablesBefore).Order());
        Assert.Equal(before, await SnapshotAsync(kit.DatabasePath));
        Assert.Equal(2, (await kit.StoredNotesAsync()).Count);
    }

    private static async Task SeedFlashcardsAndMapAsync(string path)
    {
        var now = DateTimeOffset.UtcNow;
        await using (var flashcards = new FlashcardStore(new TestLogger(), path))
        {
            await flashcards.InitializeAsync();
            await flashcards.WriteAsync(async (conn, tx, ct) =>
            {
                await new PresetRepository().UpsertAsync(conn, tx, FlashcardPreset.CreateStandard(now) with { Id = FlashcardPreset.StandardPresetId }, ct);
                await new DeckRepository().UpsertAsync(conn, tx, new FlashcardDeckHeader(
                    "deck-1", null, FlashcardPreset.StandardPresetId, "Deck", null, Array.Empty<string>(), 0, null, null, now, now), ct);
            });
        }

        await using (var maps = new MindmapStore(new TestLogger(), path))
        {
            await maps.InitializeAsync();
            await maps.SaveAsync(
                new MindmapDocument { Id = "m1", Title = "Rock cycle", Revision = 1, CreatedAt = DateTime.UtcNow, ModifiedAt = DateTime.UtcNow, Elements = [] },
                new MindmapSearchDelta { FullReplace = true });
        }

        SqliteTestPools.ClearPoolFor(path);
    }

    [Fact]
    public async Task A_file_written_by_a_newer_build_is_refused_and_left_as_it_is()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, NewRows(2))).IsSuccess);
        await kit.ExecAsync("ALTER TABLE Databases ADD COLUMN Flag TEXT NULL");
        await kit.ExecAsync("INSERT INTO DatabaseSchemaVersion (Version, AppliedAt) VALUES (2, '2026-12-03T00:00:00.0000000+00:00')");
        await kit.ExecAsync("DROP TABLE DatabaseRows");

        var older = new DatabaseStore(kit.Notes, kit.Logger, kit.Time);
        await Assert.ThrowsAsync<NewerSchemaException>(() => older.InitializeAsync());
        await Assert.ThrowsAsync<NewerSchemaException>(() => older.UpdateAsync("db-1", d => d with { Title = "Renamed" }));

        Assert.Equal("2", await kit.TextAsync("SELECT COUNT(*) FROM DatabaseSchemaVersion"));
        Assert.Equal("0", await kit.TextAsync("SELECT COUNT(*) FROM sqlite_master WHERE name = 'DatabaseRows'"));
        Assert.NotEqual("Renamed", await kit.TextAsync("SELECT Title FROM Databases WHERE Id = 'db-1'"));
    }
}
