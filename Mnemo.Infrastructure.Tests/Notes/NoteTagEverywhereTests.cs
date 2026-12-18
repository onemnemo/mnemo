using Mnemo.Core.Models;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Tests.Notes;

public sealed class NoteTagEverywhereTests
{
    private static async Task<Note> NoteAsync(NoteSidMigrationHarness h, string title, params string[] tags)
    {
        var note = new Note { Title = title, Tags = [.. tags], Blocks = [] };
        Assert.Equal(NoteCommitOutcome.Applied, (await h.Store.PutAsync(note)).Outcome);
        return (await h.Notes.GetNoteAsync(note.NoteId))!;
    }

    private static async Task<List<string>> TagsAsync(NoteSidMigrationHarness h, string noteId) =>
        [.. (await h.Notes.GetNoteAsync(noteId))!.Tags ?? []];

    [Fact]
    public async Task A_removed_tag_comes_back_in_its_place_and_spelling_and_edit_times_stay()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var a = await NoteAsync(h, "A", "exam", "Maths", "week 1");
        var b = await NoteAsync(h, "B", "maths");
        var c = await NoteAsync(h, "C", "biology");

        var places = await h.Store.RemoveTagEverywhereAsync("MATHS");

        Assert.Equal([new NoteTagPlace(a.NoteId, 1, "Maths"), new NoteTagPlace(b.NoteId, 0, "maths")], places.OrderBy(p => p.Tag, StringComparer.Ordinal));
        Assert.Equal(["exam", "week 1"], await TagsAsync(h, a.NoteId));
        Assert.Empty(await TagsAsync(h, b.NoteId));
        Assert.Equal(["biology"], await TagsAsync(h, c.NoteId));
        Assert.Equal(a.ModifiedAt, (await h.Notes.GetNoteAsync(a.NoteId))!.ModifiedAt);

        var restored = await h.Store.RestoreTagAsync(places);

        Assert.Equal(2, restored.Count);
        Assert.Equal(["exam", "Maths", "week 1"], await TagsAsync(h, a.NoteId));
        Assert.Equal(["maths"], await TagsAsync(h, b.NoteId));
        Assert.Equal(a.ModifiedAt, (await h.Notes.GetNoteAsync(a.NoteId))!.ModifiedAt);
    }

    [Fact]
    public async Task A_restore_skips_a_note_that_already_has_the_tag_again()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var a = await NoteAsync(h, "A", "maths");
        var places = await h.Store.RemoveTagEverywhereAsync("maths");
        await h.Store.EditTagsAsync(a.NoteId, ["Maths"], []);

        Assert.Empty(await h.Store.RestoreTagAsync(places));
        Assert.Equal(["Maths"], await TagsAsync(h, a.NoteId));
    }

    [Fact]
    public async Task A_rename_everywhere_merges_into_an_existing_tag_and_leaves_edit_times()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var a = await NoteAsync(h, "A", "math", "exam");
        var b = await NoteAsync(h, "B", "algebra", "Math");
        var c = await NoteAsync(h, "C", "biology");

        var changed = await h.Store.RenameTagEverywhereAsync("math", "algebra");

        Assert.Equal([a.NoteId, b.NoteId], changed.OrderBy(id => id == a.NoteId ? 0 : 1));
        Assert.Equal(["algebra", "exam"], await TagsAsync(h, a.NoteId));
        Assert.Equal(["algebra"], await TagsAsync(h, b.NoteId));
        Assert.Equal(["biology"], await TagsAsync(h, c.NoteId));
        Assert.Equal(b.ModifiedAt, (await h.Notes.GetNoteAsync(b.NoteId))!.ModifiedAt);
    }

    [Fact]
    public async Task A_rename_that_only_changes_case_is_applied_and_an_unchanged_name_writes_nothing()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var a = await NoteAsync(h, "A", "maths");

        Assert.Equal([a.NoteId], await h.Store.RenameTagEverywhereAsync("maths", "Maths"));
        Assert.Equal(["Maths"], await TagsAsync(h, a.NoteId));
        Assert.Empty(await h.Store.RenameTagEverywhereAsync("maths", "Maths"));
    }

    [Fact]
    public async Task A_note_in_the_trash_keeps_its_tag()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var kept = await NoteAsync(h, "Kept", "maths");
        var held = await NoteAsync(h, "Held", "maths");
        await h.Store.CaptureNoteAsync(held.NoteId, "e1");

        var places = await h.Store.RemoveTagEverywhereAsync("maths");

        Assert.Equal([new NoteTagPlace(kept.NoteId, 0, "maths")], places);
        Assert.Empty(await h.Store.RenameTagEverywhereAsync("maths", "algebra"));
        Assert.Empty(await h.Store.RestoreTagAsync([new NoteTagPlace(held.NoteId, 0, "other")]));
    }

    [Theory]
    [InlineData("{not json")]
    [InlineData("{\"NoteId\":\"broken\",\"Title\":7,\"Tags\":[\"maths\"]}")]
    [InlineData("{\"NoteId\":\"broken\",\"Tags\":[\"maths\",3]}")]
    public async Task A_damaged_note_is_skipped_and_the_others_still_change(string damaged)
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var a = await NoteAsync(h, "A", "maths");
        var b = await NoteAsync(h, "B", "maths");
        await using (var conn = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={h.DatabasePath}"))
        {
            await conn.OpenAsync();
            await using var cmd = conn.CreateCommand();
            cmd.CommandText =
                "INSERT INTO Storage (Key, Value) VALUES ('note_broken', $value);" +
                "UPDATE Storage SET Value = json_insert(Value, '$[#]', 'broken') WHERE Key = 'notes_index';";
            cmd.Parameters.AddWithValue("$value", damaged);
            await cmd.ExecuteNonQueryAsync();
        }

        Assert.Equal(new[] { a.NoteId, b.NoteId }.Order(), (await h.Store.RenameTagEverywhereAsync("maths", "algebra")).Order());
        Assert.Equal(["algebra"], await TagsAsync(h, a.NoteId));

        var places = await h.Store.RemoveTagEverywhereAsync("algebra");
        Assert.Equal(new[] { a.NoteId, b.NoteId }.Order(), places.Select(p => p.NoteId).Order());
        Assert.Empty(await TagsAsync(h, b.NoteId));
    }
}
