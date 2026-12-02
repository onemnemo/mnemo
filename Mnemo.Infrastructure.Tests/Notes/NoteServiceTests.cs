using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Tests.Notes;

public sealed class NoteServiceTests
{
    [Fact]
    public async Task The_library_comes_back_newest_modified_first()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var oldest = await SeedAsync(h, "Oldest", modifiedAt: At(2024, 1, 1));
        var newest = await SeedAsync(h, "Newest", modifiedAt: At(2026, 6, 1));
        var middle = await SeedAsync(h, "Middle", modifiedAt: At(2025, 3, 9));

        var listed = (await h.Notes.GetAllNotesAsync()).Select(n => n.NoteId).ToList();

        Assert.Equal([newest.NoteId, middle.NoteId, oldest.NoteId], listed);
    }

    [Fact]
    public async Task Notes_modified_at_the_same_instant_keep_the_order_the_index_holds()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var shared = At(2025, 5, 5);
        var first = await SeedAsync(h, "First", modifiedAt: shared);
        var second = await SeedAsync(h, "Second", modifiedAt: shared);
        var third = await SeedAsync(h, "Third", modifiedAt: shared);

        Assert.Equal([first.NoteId, second.NoteId, third.NoteId], await IndexAsync(h));

        var listed = (await h.Notes.GetAllNotesAsync()).Select(n => n.NoteId).ToList();

        Assert.Equal([first.NoteId, second.NoteId, third.NoteId], listed);
    }

    [Fact]
    public async Task A_note_the_trash_holds_is_missing_from_the_library_but_not_from_the_index()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var kept = await SeedAsync(h, "Kept", modifiedAt: At(2025, 1, 1));
        var held = await SeedAsync(h, "Held", modifiedAt: At(2026, 1, 1));

        await h.Store.CaptureNoteAsync(held.NoteId, "e1");

        var listed = (await h.Notes.GetAllNotesAsync()).Select(n => n.NoteId).ToList();

        Assert.Equal([kept.NoteId], listed);
        Assert.Contains(held.NoteId, await IndexAsync(h));
        Assert.NotNull((await h.Storage.LoadAsync<Note>($"note_{held.NoteId}")).Value);
    }

    [Fact]
    public async Task An_index_entry_with_no_stored_note_is_passed_over()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var real = await SeedAsync(h, "Real", modifiedAt: At(2025, 1, 1));

        var index = await IndexAsync(h);
        index.Insert(0, "missing-note");
        await h.Storage.SaveAsync("notes_index", index);

        var listed = (await h.Notes.GetAllNotesAsync()).Select(n => n.NoteId).ToList();

        Assert.Equal([real.NoteId], listed);
    }

    [Fact]
    public async Task The_library_carries_the_filing_a_new_notes_placement_is_computed_from()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        await SeedAsync(h, "Root note", modifiedAt: At(2025, 1, 1), order: 4);
        await SeedAsync(h, "Filed first", modifiedAt: At(2025, 1, 2), folderId: "f1", order: 0);
        await SeedAsync(h, "Filed second", modifiedAt: At(2025, 1, 3), folderId: "f1", order: 1);
        var deleted = await SeedAsync(h, "Filed and deleted", modifiedAt: At(2025, 1, 4), folderId: "f1", order: 9);

        await h.Store.CaptureNoteAsync(deleted.NoteId, "e1");

        var placement = (await h.Notes.GetAllNotesAsync())
            .Select(n => (n.FolderId, n.Order))
            .ToList();

        Assert.Equal(
            [((string?)"f1", 1), ((string?)"f1", 0), ((string?)null, 4)],
            placement);
    }

    private static async Task<Note> SeedAsync(
        NoteSidMigrationHarness h,
        string title,
        DateTime modifiedAt,
        string? folderId = null,
        int order = 0)
    {
        return await h.SeedAsync(new Note
        {
            Title = title,
            FolderId = folderId,
            Order = order,
            CreatedAt = modifiedAt,
            ModifiedAt = modifiedAt,
        });
    }

    private static DateTime At(int year, int month, int day) => new(year, month, day, 12, 0, 0, DateTimeKind.Utc);

    private static async Task<List<string>> IndexAsync(NoteSidMigrationHarness h) =>
        (await h.Storage.LoadAsync<List<string>>("notes_index")).Value ?? [];
}
