using Microsoft.Data.Sqlite;
using Mnemo.Core.Enums;
using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.ProfileBackup;

namespace Mnemo.Infrastructure.Tests.Notes;

public sealed class NoteBlockHeightStoreTests
{
    private const long Now = 1_700_000_000_000;

    [Fact]
    public async Task Rows_come_back_as_written_for_their_profile_and_width()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await NoteAsync(h, "aaaaa", "bbbbb");

        Assert.True(await h.Store.WriteBlockHeightsAsync(
            note.NoteId, 1, 640, [new("aaaaa", 11, 26.4), new("bbbbb", 4_000_000_000, 52.8)], Now));

        var rows = await h.Store.ReadBlockHeightsAsync(note.NoteId, 1, 640);

        Assert.Equal(
            new[] { new BlockHeightRow("aaaaa", 11, 26.4), new BlockHeightRow("bbbbb", 4_000_000_000, 52.8) },
            rows!.OrderBy(r => r.Sid, StringComparer.Ordinal));
        Assert.Empty((await h.Store.ReadBlockHeightsAsync(note.NoteId, 1, 720))!);
        Assert.Empty((await h.Store.ReadBlockHeightsAsync(note.NoteId, 2, 640))!);
    }

    [Fact]
    public async Task Writing_a_block_again_replaces_its_row()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await NoteAsync(h, "aaaaa");

        await h.Store.WriteBlockHeightsAsync(note.NoteId, 1, 640, [new("aaaaa", 1, 20)], Now);
        await h.Store.WriteBlockHeightsAsync(note.NoteId, 1, 640, [new("aaaaa", 2, 30)], Now + 1);

        Assert.Equal(new BlockHeightRow("aaaaa", 2, 30), Assert.Single((await h.Store.ReadBlockHeightsAsync(note.NoteId, 1, 640))!));
    }

    [Fact]
    public async Task Only_the_three_newest_widths_are_kept_for_a_block()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await NoteAsync(h, "aaaaa");

        foreach (var (width, at) in new[] { (560, 1L), (640, 2L), (720, 3L), (960, 4L) })
            await h.Store.WriteBlockHeightsAsync(note.NoteId, 1, width, [new("aaaaa", 1, 20)], Now + at);

        Assert.Empty((await h.Store.ReadBlockHeightsAsync(note.NoteId, 1, 560))!);
        foreach (var width in new[] { 640, 720, 960 })
            Assert.Single((await h.Store.ReadBlockHeightsAsync(note.NoteId, 1, width))!);
    }

    [Fact]
    public async Task A_write_for_an_unknown_or_held_note_is_refused_and_stores_nothing()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await NoteAsync(h, "aaaaa");

        Assert.False(await h.Store.WriteBlockHeightsAsync("nope", 1, 640, [new("aaaaa", 1, 20)], Now));
        Assert.Null(await h.Store.ReadBlockHeightsAsync("nope", 1, 640));

        await h.Store.CaptureNoteAsync(note.NoteId, "e1");
        Assert.False(await h.Store.WriteBlockHeightsAsync(note.NoteId, 1, 640, [new("aaaaa", 1, 20)], Now));
        Assert.Null(await h.Store.ReadBlockHeightsAsync(note.NoteId, 1, 640));
        Assert.Equal(0L, await CountAsync(h, note.NoteId));
    }

    [Fact]
    public async Task Rows_for_blocks_the_note_no_longer_has_are_dropped_on_read()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var sids = Enumerable.Range(0, 1500).Select(i => $"b{Sid.Alphabet[i / 30 / 30 % 30]}{Sid.Alphabet[i / 30 % 30]}{Sid.Alphabet[i % 30]}b").ToList();
        var note = await NoteAsync(h, [.. sids]);
        await h.Store.WriteBlockHeightsAsync(note.NoteId, 1, 640, [.. sids.Select(s => new BlockHeightRow(s, 1, 20)), new("gone1", 1, 20), new("gone2", 1, 20)], Now);
        await h.Store.WriteBlockHeightsAsync(note.NoteId, 1, 720, [new("gone1", 1, 20)], Now);

        var rows = await h.Store.ReadBlockHeightsAsync(note.NoteId, 1, 640);

        Assert.Equal(1500, rows!.Count);
        Assert.DoesNotContain(rows, r => r.Sid.StartsWith("gone"));
        Assert.Equal(1500L, await CountAsync(h, note.NoteId));
    }

    [Fact]
    public async Task A_large_write_on_top_of_three_stored_widths_is_quick_and_keeps_three()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var sids = Enumerable.Range(0, 4000)
            .Select(i => $"b{Sid.Alphabet[i / 900 % 30]}{Sid.Alphabet[i / 30 % 30]}{Sid.Alphabet[i % 30]}b")
            .ToList();
        var note = await NoteAsync(h, [.. sids]);
        foreach (var (width, at) in new[] { (560, 1L), (640, 2L), (720, 3L) })
            await h.Store.WriteBlockHeightsAsync(note.NoteId, 1, width, [.. sids.Select(s => new BlockHeightRow(s, 1, 20))], Now + at);

        var watch = System.Diagnostics.Stopwatch.StartNew();
        await h.Store.WriteBlockHeightsAsync(note.NoteId, 1, 960, [.. sids.Select(s => new BlockHeightRow(s, 1, 20))], Now + 4);
        watch.Stop();

        Assert.True(watch.ElapsedMilliseconds < 500, $"write took {watch.ElapsedMilliseconds} ms");
        Assert.Empty((await h.Store.ReadBlockHeightsAsync(note.NoteId, 1, 560))!);
        Assert.Equal(4000, (await h.Store.ReadBlockHeightsAsync(note.NoteId, 1, 960))!.Count);
        Assert.Equal(12000L, await CountAsync(h, note.NoteId));
    }

    [Fact]
    public async Task Purging_a_note_deletes_its_rows_and_leaves_other_notes_alone()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await NoteAsync(h, "aaaaa");
        var other = await NoteAsync(h, "aaaaa");
        await h.Store.WriteBlockHeightsAsync(note.NoteId, 1, 640, [new("aaaaa", 1, 20)], Now);
        await h.Store.WriteBlockHeightsAsync(other.NoteId, 1, 640, [new("aaaaa", 1, 20)], Now);

        await h.Store.CaptureNoteAsync(note.NoteId, "e1");
        Assert.Equal(1L, await CountAsync(h, note.NoteId));
        await h.Store.PurgeNoteAsync("e1");

        Assert.Equal(0L, await CountAsync(h, note.NoteId));
        Assert.Equal(1L, await CountAsync(h, other.NoteId));
    }

    [Fact]
    public async Task Deleting_a_note_outright_deletes_its_rows()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await NoteAsync(h, "aaaaa");
        await h.Store.WriteBlockHeightsAsync(note.NoteId, 1, 640, [new("aaaaa", 1, 20)], Now);

        Assert.True(await h.Store.DeleteAsync(note.NoteId));

        Assert.Equal(0L, await CountAsync(h, note.NoteId));
    }

    [Fact]
    public async Task A_backup_copy_starts_without_heights()
    {
        var directory = Directory.CreateTempSubdirectory("mnemo-heights-backup-").FullName;
        try
        {
            var path = Path.Combine(directory, "profile.db");
            await using (var connection = new SqliteConnection($"Data Source={path};Pooling=False"))
            {
                await connection.OpenAsync();
                await using var cmd = connection.CreateCommand();
                cmd.CommandText = """
                    CREATE TABLE Storage (Key TEXT PRIMARY KEY, Value TEXT);
                    CREATE TABLE NoteBlockHeights (NoteId TEXT NOT NULL, Profile INTEGER NOT NULL, WidthPx INTEGER NOT NULL, BlockSid TEXT NOT NULL, ContentHash INTEGER NOT NULL, Height REAL NOT NULL, MeasuredAt INTEGER NOT NULL, PRIMARY KEY (NoteId, Profile, WidthPx, BlockSid)) WITHOUT ROWID;
                    INSERT INTO NoteBlockHeights VALUES ('n1', 1, 640, 'aaaaa', 1, 20.5, 1);
                    """;
                await cmd.ExecuteNonQueryAsync();
            }

            await ProfileBackupDatabase.SanitizeAndDescribeAsync(path, CancellationToken.None);

            await using var check = new SqliteConnection($"Data Source={path};Mode=ReadOnly;Pooling=False");
            await check.OpenAsync();
            await using var count = check.CreateCommand();
            count.CommandText = "SELECT COUNT(*) FROM NoteBlockHeights";
            Assert.Equal(0L, await count.ExecuteScalarAsync());
        }
        finally
        {
            try { Directory.Delete(directory, true); } catch (IOException) { }
        }
    }

    [Fact]
    public async Task A_database_written_before_the_table_existed_opens_and_loads_a_note()
    {
        await using var h = NoteSidMigrationHarness.CreateWithoutDatabases();
        var note = await h.SeedAsync(new Note { Title = "Old", Blocks = [new Block { Type = BlockType.Text, Sid = "aaaaa" }] });
        Assert.False(await HasTableAsync(h));

        Assert.NotNull(await h.Store.ReadBlockHeightsAsync(note.NoteId, 1, 640));
        Assert.True(await h.Store.WriteBlockHeightsAsync(note.NoteId, 1, 640, [new("aaaaa", 1, 20)], Now));

        Assert.True(await HasTableAsync(h));
        Assert.NotNull(await h.Notes.GetNoteAsync(note.NoteId));
        Assert.Single((await h.Store.ReadBlockHeightsAsync(note.NoteId, 1, 640))!);
    }

    [Fact]
    public async Task A_purge_on_a_database_without_the_table_does_not_fail()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await NoteAsync(h, "aaaaa");
        await h.Store.CaptureNoteAsync(note.NoteId, "e1");
        await ExecuteAsync(h, "DROP TABLE NoteBlockHeights");

        await h.Store.PurgeNoteAsync("e1");

        Assert.Null((await h.Storage.LoadAsync<Note>($"note_{note.NoteId}")).Value);
    }

    private static async Task<Note> NoteAsync(NoteSidMigrationHarness h, params string[] sids)
    {
        var note = new Note
        {
            Title = "Heights",
            Blocks = [.. sids.Select(sid => new Block { Type = BlockType.Text, Sid = sid })],
        };
        Assert.True((await h.Notes.SaveNoteAsync(note)).IsSuccess);
        return (await h.Notes.GetNoteAsync(note.NoteId))!;
    }

    private static async Task<long> CountAsync(NoteSidMigrationHarness h, string noteId)
    {
        await using var connection = new SqliteConnection($"Data Source={h.DatabasePath};Pooling=False");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT COUNT(*) FROM NoteBlockHeights WHERE NoteId = $note";
        cmd.Parameters.AddWithValue("$note", noteId);
        return (long)(await cmd.ExecuteScalarAsync())!;
    }

    private static async Task<bool> HasTableAsync(NoteSidMigrationHarness h)
    {
        await using var connection = new SqliteConnection($"Data Source={h.DatabasePath};Pooling=False");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT COUNT(*) FROM sqlite_master WHERE name = 'NoteBlockHeights'";
        return (long)(await cmd.ExecuteScalarAsync())! > 0;
    }

    private static async Task ExecuteAsync(NoteSidMigrationHarness h, string sql)
    {
        await using var connection = new SqliteConnection($"Data Source={h.DatabasePath};Pooling=False");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = sql;
        await cmd.ExecuteNonQueryAsync();
    }
}
