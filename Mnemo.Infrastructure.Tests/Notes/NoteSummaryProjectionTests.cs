using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Tests.Notes;

public sealed class NoteSummaryProjectionTests
{
    [Fact]
    public async Task The_summary_read_answers_what_loading_every_note_answers()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        await SeedCorpusAsync(h);

        var whole = (await h.Notes.GetAllNotesAsync()).Select(NoteSummary.FromNote).Select(Describe).ToList();
        var projected = (await h.Notes.GetAllNoteSummariesAsync()).Select(Describe).ToList();

        Assert.Equal(whole, projected);
        Assert.Equal(7, projected.Count);
    }

    [Fact]
    public async Task Tag_lists_survive_the_projection()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var tagged = await h.SeedAsync(new Note
        {
            Title = "Tagged",
            Tags = ["geology", "exam", "unicode aeiou"],
            CreatedAt = Utc(2025, 1, 1),
            ModifiedAt = Utc(2025, 1, 1),
        });
        await h.SeedAsync(new Note { Title = "Untagged", CreatedAt = Utc(2024, 1, 1), ModifiedAt = Utc(2024, 1, 1) });

        var summaries = await h.Notes.GetAllNoteSummariesAsync();

        Assert.Equal(["geology", "exam", "unicode aeiou"], summaries.Single(s => s.NoteId == tagged.NoteId).Tags);
        Assert.Empty(summaries.Single(s => s.NoteId != tagged.NoteId).Tags);
    }

    [Fact]
    public async Task A_note_is_empty_until_its_body_holds_something()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        await SeedBodyAsync("never opened", null);
        await SeedBodyAsync("no blocks", []);
        await SeedBodyAsync("one blank line", [new Block { Spans = [InlineSpan.Plain("  ")] }]);
        await SeedBodyAsync("one written line", [new Block { Spans = [InlineSpan.Plain("Hello")] }]);
        await SeedBodyAsync("only a divider", [new Block { Type = BlockType.Divider }]);
        await SeedBodyAsync("legacy text", null, "old markdown");

        var summaries = await h.Notes.GetAllNoteSummariesAsync();
        var whole = (await h.Notes.GetAllNotesAsync()).Select(NoteSummary.FromNote).ToList();

        Assert.Equal(
            ["never opened", "no blocks", "one blank line"],
            summaries.Where(s => s.IsEmpty).Select(s => s.Title).Order());
        Assert.Equal(whole.Select(Describe), summaries.Select(Describe));

        Task<Note> SeedBodyAsync(string title, List<Block>? blocks, string content = "") => h.SeedAsync(new Note
        {
            Title = title,
            Blocks = blocks,
            Content = content,
            CreatedAt = Utc(2025, 1, 1),
            ModifiedAt = Utc(2025, 1, 1),
        });
    }

    [Fact]
    public async Task A_note_with_block_rows_is_empty_only_when_its_rows_are()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        await PutBodyAsync("one blank line", [new Block { Spans = [InlineSpan.Plain("  ")] }]);
        await PutBodyAsync("one written line", [new Block { Spans = [InlineSpan.Plain("Hello")] }]);
        await PutBodyAsync("two lines", [new Block { Spans = [InlineSpan.Plain("")] }, new Block { Spans = [InlineSpan.Plain("")] }]);
        Assert.Equal(3L, await CountRowNotesAsync());

        var summaries = await h.Notes.GetAllNoteSummariesAsync();
        var whole = (await h.Notes.GetAllNotesAsync()).Select(NoteSummary.FromNote).ToList();

        Assert.Equal(["one blank line"], summaries.Where(s => s.IsEmpty).Select(s => s.Title));
        Assert.Equal(whole.OrderBy(s => s.NoteId).Select(Describe), summaries.OrderBy(s => s.NoteId).Select(Describe));

        async Task PutBodyAsync(string title, List<Block> blocks) =>
            Assert.Equal(NoteCommitOutcome.Applied, (await h.Store.PutAsync(new Note { Title = title, Blocks = blocks })).Outcome);

        async Task<long> CountRowNotesAsync()
        {
            await using var connection = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={h.DatabasePath};Pooling=False");
            await connection.OpenAsync();
            await using var cmd = connection.CreateCommand();
            cmd.CommandText = "SELECT COUNT(*) FROM NoteBlockOrder;";
            return (long)(await cmd.ExecuteScalarAsync())!;
        }
    }

    [Fact]
    public async Task A_note_whose_one_block_row_is_missing_does_not_break_the_list()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        Assert.Equal(NoteCommitOutcome.Applied, (await h.Store.PutAsync(new Note { Title = "damaged", Blocks = [new Block { Spans = [InlineSpan.Plain("Hello")] }] })).Outcome);
        Assert.Equal(NoteCommitOutcome.Applied, (await h.Store.PutAsync(new Note { Title = "fine", Blocks = [new Block { Spans = [InlineSpan.Plain("")] }] })).Outcome);
        await using (var connection = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={h.DatabasePath};Pooling=False"))
        {
            await connection.OpenAsync();
            await using var cmd = connection.CreateCommand();
            cmd.CommandText = "DELETE FROM NoteBlocks WHERE NoteId = (SELECT substr(Key, 6) FROM Storage WHERE Key LIKE 'note\\_%' ESCAPE '\\' AND json_extract(Value, '$.Title') = 'damaged');";
            Assert.Equal(1, await cmd.ExecuteNonQueryAsync());
        }

        var summaries = await h.Notes.GetAllNoteSummariesAsync();

        Assert.Equal([("damaged", false), ("fine", true)], summaries.OrderBy(s => s.Title).Select(s => (s.Title, s.IsEmpty)));
    }

    [Fact]
    public async Task A_timestamp_stored_without_a_kind_comes_back_without_one_and_at_the_same_instant()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var unspecified = new DateTime(2025, 3, 4, 5, 6, 7, DateTimeKind.Unspecified);
        var note = await h.SeedAsync(new Note
        {
            Title = "No kind",
            CreatedAt = unspecified,
            ModifiedAt = unspecified,
        });

        var summary = (await h.Notes.GetAllNoteSummariesAsync()).Single(s => s.NoteId == note.NoteId);

        Assert.Equal(DateTimeKind.Unspecified, summary.ModifiedAt.Kind);
        Assert.Equal(DateTimeKind.Unspecified, summary.CreatedAt.Kind);
        Assert.Equal(unspecified.Ticks, summary.ModifiedAt.Ticks);
        Assert.Equal(unspecified.Ticks, summary.CreatedAt.Ticks);

        var utcNote = await h.SeedAsync(new Note { Title = "Utc", CreatedAt = Utc(2025, 6, 7), ModifiedAt = Utc(2025, 6, 7) });
        var utcSummary = (await h.Notes.GetAllNoteSummariesAsync()).Single(s => s.NoteId == utcNote.NoteId);
        Assert.Equal(DateTimeKind.Utc, utcSummary.ModifiedAt.Kind);
        Assert.Equal(Utc(2025, 6, 7).Ticks, utcSummary.ModifiedAt.Ticks);
    }

    [Fact]
    public async Task The_id_is_read_from_the_stored_note_id_and_not_from_a_field_named_id()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        await SeedRawAsync(h, "real-id", """
            {"NoteId":"real-id","Id":"decoy-id","Title":"Two names","CreatedAt":"2025-01-01T00:00:00Z","ModifiedAt":"2025-01-01T00:00:00Z"}
            """);

        var summary = Assert.Single(await h.Notes.GetAllNoteSummariesAsync());

        Assert.Equal("real-id", summary.NoteId);
        Assert.Equal("Two names", summary.Title);
    }

    [Fact]
    public async Task A_row_from_before_a_field_existed_reads_as_that_fields_default()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        await SeedRawAsync(h, "legacy", """
            {"NoteId":"legacy","Title":"Old","Content":"","CreatedAt":"2020-05-06T07:08:09Z","ModifiedAt":"2020-05-06T07:08:09Z"}
            """);

        var summary = Assert.Single(await h.Notes.GetAllNoteSummariesAsync());

        Assert.Equal(0, summary.Ver);
        Assert.Equal(string.Empty, summary.Sid);
        Assert.Empty(summary.Tags);
        Assert.Null(summary.FolderId);
        Assert.Null(summary.ParentNoteId);
        Assert.Null(summary.Emoji);
        Assert.Null(summary.Cover);
        Assert.Null(summary.CoverCrop);
        Assert.Equal(0, summary.Order);
        Assert.False(summary.IsFavorite);

        var whole = NoteSummary.FromNote((await h.Notes.GetAllNotesAsync()).Single());
        Assert.Equal(Describe(whole), Describe(summary));
    }

    [Fact]
    public async Task A_note_the_trash_holds_is_missing_from_the_summary_read_too()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var kept = await h.SeedAsync(new Note { Title = "Kept", CreatedAt = Utc(2025, 1, 1), ModifiedAt = Utc(2025, 1, 1) });
        var held = await h.SeedAsync(new Note { Title = "Held", CreatedAt = Utc(2026, 1, 1), ModifiedAt = Utc(2026, 1, 1) });

        await h.Store.CaptureNoteAsync(held.NoteId, "e1");

        var summaries = await h.Notes.GetAllNoteSummariesAsync();

        Assert.Equal([kept.NoteId], summaries.Select(s => s.NoteId));
    }

    [Fact]
    public async Task An_index_entry_with_no_stored_note_is_passed_over_by_the_summary_read()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var real = await h.SeedAsync(new Note { Title = "Real", CreatedAt = Utc(2025, 1, 1), ModifiedAt = Utc(2025, 1, 1) });

        var index = (await h.Storage.LoadAsync<List<string>>("notes_index")).Value ?? [];
        index.Insert(0, "missing-note");
        await h.Storage.SaveAsync("notes_index", index);

        var summaries = await h.Notes.GetAllNoteSummariesAsync();

        Assert.Equal([real.NoteId], summaries.Select(s => s.NoteId));
    }

    [Fact]
    public async Task An_empty_library_reads_as_nothing_rather_than_as_a_query()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();

        Assert.Empty(await h.Notes.GetAllNoteSummariesAsync());
    }

    private static async Task SeedCorpusAsync(NoteSidMigrationHarness h)
    {
        var shared = Utc(2025, 4, 1);

        await h.SeedAsync(new Note
        {
            Title = "Bare",
            CreatedAt = Utc(2023, 1, 2),
            ModifiedAt = Utc(2023, 1, 2),
        });

        await h.SeedAsync(new Note
        {
            Title = "Decorated",
            Sid = "n7k2",
            Ver = 41,
            FolderId = "folder-1",
            ParentNoteId = "parent-1",
            Order = 3,
            IsFavorite = true,
            Emoji = "*",
            Cover = "asset:cover-1",
            CoverCrop = """{"x":0,"y":0.1,"w":0.8,"h":0.6,"aspect":1.5}""",
            Tags = ["one", "two"],
            CreatedAt = Utc(2024, 8, 9),
            ModifiedAt = Utc(2026, 2, 2),
        });

        await h.SeedAsync(new Note
        {
            Title = "Written without a kind",
            CreatedAt = new DateTime(2025, 7, 7, 7, 7, 7, DateTimeKind.Unspecified),
            ModifiedAt = new DateTime(2025, 7, 7, 7, 7, 7, DateTimeKind.Unspecified),
        });

        await h.SeedAsync(new Note
        {
            Title = "Written as local time",
            CreatedAt = new DateTime(2025, 9, 9, 9, 9, 9, DateTimeKind.Local),
            ModifiedAt = new DateTime(2025, 9, 9, 9, 9, 9, DateTimeKind.Local),
        });

        await h.SeedAsync(new Note { Title = "Tied first", CreatedAt = shared, ModifiedAt = shared });
        await h.SeedAsync(new Note { Title = "Tied second", CreatedAt = shared, ModifiedAt = shared });

        await h.SeedAsync(new Note
        {
            Title = "With a body",
            Content = "legacy markdown",
            Blocks = [NoteSidMigrationHarness.TextBlock("b1"), NoteSidMigrationHarness.TextBlock("b2")],
            CreatedAt = Utc(2022, 3, 4),
            ModifiedAt = Utc(2022, 3, 4),
        });
    }

    private static async Task SeedRawAsync(NoteSidMigrationHarness h, string noteId, string json)
    {
        using var document = JsonDocument.Parse(json);
        await h.Storage.SaveAsync($"note_{noteId}", document.RootElement);

        var index = (await h.Storage.LoadAsync<List<string>>("notes_index")).Value ?? [];
        index.Add(noteId);
        await h.Storage.SaveAsync("notes_index", index);
    }

    private static string Describe(NoteSummary summary) => string.Join(
        " | ",
        summary.NoteId,
        summary.Sid,
        summary.Ver,
        summary.Title,
        summary.FolderId ?? "<none>",
        summary.ParentNoteId ?? "<none>",
        summary.Order,
        summary.IsFavorite,
        $"{summary.CreatedAt.Ticks}/{summary.CreatedAt.Kind}",
        $"{summary.ModifiedAt.Ticks}/{summary.ModifiedAt.Kind}",
        summary.Emoji ?? "<none>",
        summary.Cover ?? "<none>",
        summary.CoverCrop ?? "<none>",
        string.Join(",", summary.Tags),
        summary.IsEmpty);

    private static DateTime Utc(int year, int month, int day) => new(year, month, day, 12, 0, 0, DateTimeKind.Utc);
}
