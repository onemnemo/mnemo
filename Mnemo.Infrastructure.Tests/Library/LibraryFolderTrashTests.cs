using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Infrastructure.Services.Flashcards.Trash;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Mindmap.Trash;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Notes.Trash;
using Mnemo.Infrastructure.Services.Trash;

namespace Mnemo.Infrastructure.Tests.Library;

public sealed class LibraryFolderTrashTests : IAsyncLifetime
{
    private OldLayoutProfile _profile = null!;
    private LibraryStore _library = null!;
    private LibraryFolderService _folders = null!;
    private TrashService _trash = null!;
    private LibraryFolderTrashSource _source = null!;

    public async Task InitializeAsync()
    {
        _profile = await OldLayoutProfile.CreateAsync(oldLayout: false);
        _library = new LibraryStore(_profile.Logger, _profile.Path);
        _folders = new LibraryFolderService(_library);
        _source = new LibraryFolderTrashSource(_library, _profile.Notes);
        _trash = new TrashService(
            new TrashStore(_profile.TrashDatabase),
            new TrashSourceRegistry([
                new NoteTrashSource(_profile.Notes),
                new FlashcardDeckTrashSource(_profile.Flashcards),
                new FlashcardFactTrashSource(_profile.Flashcards),
                new FlashcardCardTrashSource(_profile.Flashcards),
                new MindmapTrashSource(_profile.Maps),
                _source,
            ]),
            _profile.Logger);
    }

    public async Task DisposeAsync()
    {
        _trash.Dispose();
        await _library.DisposeAsync();
        await _profile.DisposeAsync();
    }

    private async Task<string> FolderAsync(string name, string? parent = null) =>
        (await _folders.CreateAsync(name, parent)).Value!.Id;

    [Fact]
    public async Task A_note_with_block_rows_comes_back_with_its_folder_and_purge_removes_the_rows()
    {
        var folder = await FolderAsync("Biology");
        await using var notes = new NoteCommitStore(_profile.Logger, _profile.Path, blockRows: true);
        await notes.PutAsync(new Note { NoteId = "long", FolderId = folder, Blocks = [new Block { Type = BlockType.Text, Sid = "aaaaa", Spans = [InlineSpan.Plain("kept")] }] });

        var entry = Assert.Single((await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, folder)])).Entries);
        await _trash.RestoreAsync([entry.Id]);
        Assert.Equal("kept", Assert.Single((await notes.LoadAsync("long")).Value!.Blocks!).Content);

        entry = Assert.Single((await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, folder)])).Entries);
        Assert.Equal(1, await _profile.CountAsync("SELECT COUNT(*) FROM NoteBlocks;"));
        Assert.True((await _trash.PurgeAsync(entry.Id)).Purged);
        Assert.Equal(0, await _profile.CountAsync("SELECT (SELECT COUNT(*) FROM NoteBlocks) + (SELECT COUNT(*) FROM NoteBlockOrder);"));
    }

    [Fact]
    public async Task One_entry_takes_the_subfolders_and_every_kind_of_item_and_restore_puts_them_back()
    {
        var top = await FolderAsync("Biology");
        var inner = await FolderAsync("Cells", top);
        await _profile.NoteAsync("n-top", "T", top);
        await _profile.NoteAsync("n-inner", "I", inner);
        await _profile.DeckAsync("deck", inner, cards: 2);
        var map = await _profile.MapAsync("M", top);
        await _profile.NoteAsync("n-outside", "O", null);

        var action = await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, top)]);

        var entry = Assert.Single(action.Entries);
        Assert.Equal("Biology", entry.Title);
        Assert.Equal(4, entry.ContainedCount);
        Assert.Empty(await _folders.ListAsync());
        Assert.Equal(2, await _profile.CountAsync("SELECT COUNT(*) FROM json_each((SELECT Value FROM Storage WHERE Key = 'notes_trash'));"));
        Assert.Equal(1, await _profile.CountAsync("SELECT COUNT(*) FROM FlashcardDecks WHERE TrashId IS NOT NULL;"));
        Assert.Equal(2, await _profile.CountAsync("SELECT COUNT(*) FROM FlashcardCards WHERE TrashId IS NOT NULL;"));
        Assert.Equal(1, await _profile.CountAsync("SELECT COUNT(*) FROM Mindmaps WHERE TrashId IS NOT NULL;"));

        var restored = Assert.Single(await _trash.RestoreAsync([entry.Id]));

        Assert.Equal(TrashRestoreOutcome.Restored, restored.Outcome);
        Assert.Equal(2, (await _folders.ListAsync()).Count);
        Assert.Equal(top, (await _folders.GetAsync(inner))!.ParentId);
        Assert.Equal(0, await _profile.CountAsync("SELECT COUNT(*) FROM json_each((SELECT Value FROM Storage WHERE Key = 'notes_trash'));"));
        Assert.Equal(0, await _profile.CountAsync("SELECT COUNT(*) FROM FlashcardDecks WHERE TrashId IS NOT NULL;"));
        Assert.Equal(0, await _profile.CountAsync("SELECT COUNT(*) FROM FlashcardCards WHERE TrashId IS NOT NULL;"));
        Assert.Equal(0, await _profile.CountAsync("SELECT COUNT(*) FROM Mindmaps WHERE TrashId IS NOT NULL;"));
        Assert.Equal(inner, await _profile.TextAsync("SELECT FolderId FROM FlashcardDecks WHERE Id = 'deck';"));
        Assert.Equal(top, await _profile.TextAsync("SELECT FolderId FROM Mindmaps WHERE Id = $id;", ("$id", map)));
    }

    [Fact]
    public async Task Restoring_under_a_parent_that_is_gone_puts_the_folder_at_the_root()
    {
        var parent = await FolderAsync("Parent");
        var child = await FolderAsync("Child", parent);
        await _profile.DeckAsync("deck", child);
        var action = await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, child)]);
        await _profile.ExecAsync("DELETE FROM LibraryFolders WHERE Id = $id;", ("$id", parent));

        var restored = Assert.Single(await _trash.RestoreAsync([action.Entries[0].Id]));

        Assert.Equal(TrashRestoreOutcome.Rooted, restored.Outcome);
        Assert.Null((await _folders.GetAsync(child))!.ParentId);
    }

    [Fact]
    public async Task A_subfolder_another_entry_holds_stays_with_that_entry()
    {
        var top = await FolderAsync("Top");
        var inner = await FolderAsync("Inner", top);
        await _profile.NoteAsync("n-inner", "I", inner);
        var first = await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, inner)]);
        var second = await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, top)]);

        await _trash.RestoreAsync([second.Entries[0].Id]);

        Assert.Equal([top], (await _folders.ListAsync()).Select(f => f.Id).ToList());
        Assert.True(await _source.HoldsAsync(first.Entries[0].Id));
    }

    [Fact]
    public async Task Purging_a_folder_is_refused_while_another_entry_holds_a_subfolder()
    {
        var top = await FolderAsync("Top");
        var inner = await FolderAsync("Inner", top);
        var first = await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, inner)]);
        var second = await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, top)]);

        var blocked = await _trash.PurgeAsync(second.Entries[0].Id);

        Assert.False(blocked.Purged);
        Assert.Equal([first.Entries[0].Id], blocked.BlockingEntryIds);
        Assert.Equal(2, await _profile.CountAsync("SELECT COUNT(*) FROM LibraryFolders;"));
    }

    [Fact]
    public async Task Restoring_a_folder_whose_parent_is_also_in_the_trash_waits_for_the_parent()
    {
        var top = await FolderAsync("Top");
        var inner = await FolderAsync("Inner", top);
        var innerEntry = (await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, inner)])).Entries[0];
        await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, top)]);

        var result = Assert.Single(await _trash.RestoreAsync([innerEntry.Id]));

        Assert.Equal(TrashRestoreOutcome.BlockedByContainer, result.Outcome);
    }

    [Fact]
    public async Task Purging_a_folder_entry_destroys_the_folders_and_the_items_in_them()
    {
        var top = await FolderAsync("Top");
        await _profile.NoteAsync("n1", "N", top);
        await _profile.DeckAsync("deck", top, cards: 2);
        await _profile.MapAsync("M", top);
        var entry = (await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, top)])).Entries[0];

        var purged = await _trash.PurgeAsync(entry.Id);

        Assert.True(purged.Purged);
        Assert.Equal(0, await _profile.CountAsync("SELECT COUNT(*) FROM LibraryFolders;"));
        Assert.Equal(0, await _profile.CountAsync("SELECT COUNT(*) FROM FlashcardDecks;"));
        Assert.Equal(0, await _profile.CountAsync("SELECT COUNT(*) FROM FlashcardCards;"));
        Assert.Equal(0, await _profile.CountAsync("SELECT COUNT(*) FROM Mindmaps;"));
        Assert.Equal(0, await _profile.CountAsync("SELECT COUNT(*) FROM Storage WHERE Key = 'note_n1';"));
    }

    [Fact]
    public async Task A_folder_entry_is_never_mistaken_for_an_item_entry()
    {
        var top = await FolderAsync("Top");
        await _profile.NoteAsync("in-folder", "N", top);
        await _profile.NoteAsync("loose", "L", null);
        var folderEntry = (await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, top)])).Entries[0];
        var noteEntry = (await _trash.DeleteAsync([new TrashDeleteRequest(NoteTrashSource.TrashKind, "loose")])).Entries[0];
        var notes = new NoteTrashSource(_profile.Notes);

        Assert.True(await _source.HoldsAsync(folderEntry.Id));
        Assert.False(await notes.HoldsAsync(folderEntry.Id));
        Assert.False(await _source.HoldsAsync(noteEntry.Id));
        Assert.True(await notes.HoldsAsync(noteEntry.Id));
        Assert.Equal([folderEntry.Id], await _source.HeldEntryIdsAsync());
        Assert.Equal([noteEntry.Id], await notes.HeldEntryIdsAsync());
    }

    [Fact]
    public async Task Releasing_a_folder_entry_lets_go_of_everything_it_marked()
    {
        var top = await FolderAsync("Top");
        await _profile.NoteAsync("n1", "N", top);
        await _profile.DeckAsync("deck", top, cards: 1);
        await _profile.MapAsync("M", top);
        var entry = (await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, top)])).Entries[0];

        await _source.ReleaseAsync([entry.Id]);

        Assert.Single(await _folders.ListAsync());
        Assert.Equal(0, await _profile.CountAsync("SELECT COUNT(*) FROM json_each((SELECT Value FROM Storage WHERE Key = 'notes_trash'));"));
        Assert.Equal(0, await _profile.CountAsync("SELECT COUNT(*) FROM FlashcardDecks WHERE TrashId IS NOT NULL;"));
        Assert.Equal(0, await _profile.CountAsync("SELECT COUNT(*) FROM FlashcardCards WHERE TrashId IS NOT NULL;"));
        Assert.Equal(0, await _profile.CountAsync("SELECT COUNT(*) FROM Mindmaps WHERE TrashId IS NOT NULL;"));
        Assert.Empty(await _source.HeldEntryIdsAsync());
    }

    [Fact]
    public async Task Preparing_a_folder_reports_its_name_origin_and_contents_without_changing_anything()
    {
        var top = await FolderAsync("Science");
        var inner = await FolderAsync("Geology", top);
        await _profile.NoteAsync("n1", "N", inner);
        await _profile.DeckAsync("deck", inner);

        var snapshot = await _source.PrepareAsync(inner);

        Assert.Equal("Geology", snapshot!.Title);
        Assert.Equal("Science", snapshot.Origin);
        Assert.Equal(2, snapshot.ContainedCount);
        Assert.Null(await _source.PrepareAsync("nope"));
        Assert.Equal(2, (await _folders.ListAsync()).Count);
    }
}
