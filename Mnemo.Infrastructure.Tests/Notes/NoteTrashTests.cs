using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Notes.Persistence;

namespace Mnemo.Infrastructure.Tests.Notes;

public sealed class NoteTrashTests
{
    [Fact]
    public async Task A_held_note_leaves_the_library_without_leaving_the_index()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await NoteAsync(h, "Rock cycle");

        var snapshot = await h.Store.CaptureNoteAsync(note.NoteId, "e1");

        Assert.NotNull(snapshot);
        Assert.Equal("Rock cycle", snapshot!.Title);
        Assert.Null(await h.Notes.GetNoteAsync(note.NoteId));
        Assert.Empty(await h.Notes.GetAllNotesAsync());

        Assert.Contains(note.NoteId, await IndexAsync(h));
        Assert.NotNull((await h.Storage.LoadAsync<Note>($"note_{note.NoteId}")).Value);
    }

    [Fact]
    public async Task A_held_note_cannot_be_written_over()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await NoteAsync(h, "Before", body: "first");
        await h.Store.CaptureNoteAsync(note.NoteId, "e1");

        var commit = await h.Store.CommitAsync(note.NoteId, Body("second"), note.Ver, "req-1");
        var metadata = await h.Store.UpdateMetadataAsync(
            note.NoteId,
            NoteMetadata.FromNote(note) with { Title = "After" });
        var put = await h.Notes.SaveNoteAsync(new Note { NoteId = note.NoteId, Title = "After" });

        Assert.Equal(NoteCommitOutcome.NotFound, commit.Outcome);
        Assert.Equal(NoteCommitOutcome.NotFound, metadata.Outcome);
        Assert.False(put.IsSuccess);

        var stored = (await h.Storage.LoadAsync<Note>($"note_{note.NoteId}")).Value!;
        Assert.Equal("Before", stored.Title);
        Assert.Equal("first", stored.Blocks![0].Content);
    }

    [Fact]
    public async Task A_held_note_cannot_be_deleted()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await NoteAsync(h, "Rock cycle");
        await h.Store.CaptureNoteAsync(note.NoteId, "e1");

        var deleted = await h.Notes.DeleteNoteAsync(note.NoteId);

        Assert.False(deleted.IsSuccess);
        Assert.NotNull((await h.Storage.LoadAsync<Note>($"note_{note.NoteId}")).Value);
    }

    [Fact]
    public async Task Deleting_a_held_note_outright_is_refused()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await NoteAsync(h, "Rock cycle");
        await h.Store.CaptureNoteAsync(note.NoteId, "e1");

        Assert.False(await h.Store.DeleteAsync(note.NoteId));
        Assert.NotNull((await h.Storage.LoadAsync<Note>($"note_{note.NoteId}")).Value);
        Assert.Contains(note.NoteId, await IndexAsync(h));
    }

    [Fact]
    public async Task Preparing_a_note_reports_the_folder_it_would_come_back_to()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var folder = await FolderAsync(h, "Geology");
        var note = await NoteAsync(h, "Rock cycle", folder.FolderId);

        var snapshot = await h.Store.PrepareNoteAsync(note.NoteId);

        Assert.Equal("Rock cycle", snapshot!.Title);
        Assert.Equal("Geology", snapshot.Origin);
        Assert.Equal(0, snapshot.ContainedCount);
        Assert.Null(await h.Store.PrepareNoteAsync("nope"));
    }

    [Fact]
    public async Task Preparing_a_note_the_trash_already_holds_reports_nothing()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await NoteAsync(h, "Rock cycle");
        await h.Store.CaptureNoteAsync(note.NoteId, "e1");

        Assert.Null(await h.Store.PrepareNoteAsync(note.NoteId));
    }

    [Fact]
    public async Task Capturing_the_same_note_twice_under_one_entry_lands_once()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await NoteAsync(h, "Rock cycle");

        Assert.NotNull(await h.Store.CaptureNoteAsync(note.NoteId, "e1"));
        Assert.NotNull(await h.Store.CaptureNoteAsync(note.NoteId, "e1"));
        Assert.Null(await h.Store.CaptureNoteAsync(note.NoteId, "e2"));

        Assert.Equal(new[] { "e1" }, await h.Store.HeldNoteEntryIdsAsync());
    }

    [Fact]
    public async Task Restoring_a_note_puts_it_back_in_the_folder_it_came_from()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var folder = await FolderAsync(h, "Geology");
        var note = await NoteAsync(h, "Rock cycle", folder.FolderId);
        await h.Store.CaptureNoteAsync(note.NoteId, "e1");

        var restore = await h.Store.RestoreNoteAsync("e1");

        Assert.Equal(TrashRestoreOutcome.Restored, restore.Outcome);
        Assert.Equal(folder.FolderId, restore.DestinationId);
        Assert.Equal("Geology", restore.DestinationName);

        var back = await h.Notes.GetNoteAsync(note.NoteId);
        Assert.Equal(folder.FolderId, back!.FolderId);
    }

    [Fact]
    public async Task A_restored_note_is_the_same_note_rather_than_a_copy()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await NoteAsync(h, "Rock cycle", body: "granite");
        await h.Store.CaptureNoteAsync(note.NoteId, "e1");
        await h.Store.RestoreNoteAsync("e1");

        var back = (await h.Notes.GetNoteAsync(note.NoteId))!;
        Assert.Equal(note.Sid, back.Sid);
        Assert.Equal(note.Ver, back.Ver);
        Assert.Equal("granite", back.Blocks![0].Content);
    }

    [Fact]
    public async Task A_note_whose_folder_went_away_comes_back_to_the_root()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var folder = await FolderAsync(h, "Geology");
        var note = await NoteAsync(h, "Rock cycle", folder.FolderId);
        await h.Store.CaptureNoteAsync(note.NoteId, "e1");
        await h.Folders.DeleteFolderAsync(folder.FolderId);

        var restore = await h.Store.RestoreNoteAsync("e1");

        Assert.Equal(TrashRestoreOutcome.Rooted, restore.Outcome);
        var back = (await h.Notes.GetNoteAsync(note.NoteId))!;
        Assert.Null(back.FolderId);
        Assert.Equal(string.Empty, back.FolderPath);
    }

    [Fact]
    public async Task A_note_whose_folder_is_in_the_trash_too_waits_for_it()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var folder = await FolderAsync(h, "Geology");
        var note = await NoteAsync(h, "Rock cycle", folder.FolderId);

        await h.Store.CaptureNoteAsync(note.NoteId, "e1");
        await h.FolderTrash.CaptureAsync(folder.FolderId, "e2");

        Assert.Equal(TrashRestoreOutcome.BlockedByContainer, (await h.Store.RestoreNoteAsync("e1")).Outcome);
        Assert.Null(await h.Notes.GetNoteAsync(note.NoteId));

        await h.FolderTrash.RestoreAsync("e2");
        Assert.Equal(TrashRestoreOutcome.Restored, (await h.Store.RestoreNoteAsync("e1")).Outcome);
        Assert.Equal(folder.FolderId, (await h.Notes.GetNoteAsync(note.NoteId))!.FolderId);
    }

    [Fact]
    public async Task Restoring_an_entry_nothing_is_held_under_reports_it_missing()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();

        Assert.Equal(TrashRestoreOutcome.Missing, (await h.Store.RestoreNoteAsync("e1")).Outcome);
        Assert.Equal(TrashRestoreOutcome.Missing, (await h.FolderTrash.RestoreAsync("e1")).Outcome);
    }

    [Fact]
    public async Task Purging_a_note_destroys_it_and_drops_it_from_the_index()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await NoteAsync(h, "Rock cycle");
        await h.Store.CaptureNoteAsync(note.NoteId, "e1");

        await h.Store.PurgeNoteAsync("e1");

        Assert.Null((await h.Storage.LoadAsync<Note>($"note_{note.NoteId}")).Value);
        Assert.DoesNotContain(note.NoteId, await IndexAsync(h));
        Assert.False(await h.Store.NoteHoldsAsync("e1"));
    }

    [Fact]
    public async Task Purging_an_entry_twice_is_not_an_error()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await NoteAsync(h, "Rock cycle");
        await h.Store.CaptureNoteAsync(note.NoteId, "e1");

        await h.Store.PurgeNoteAsync("e1");
        await h.Store.PurgeNoteAsync("e1");

        Assert.Empty(await IndexAsync(h));
    }

    [Fact]
    public async Task Releasing_an_entry_returns_its_rows_without_reading_as_a_restore()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var folder = await FolderAsync(h, "Geology");
        var note = await NoteAsync(h, "Rock cycle", folder.FolderId);
        await h.Store.CaptureNoteAsync(note.NoteId, "e1");

        await h.Store.ReleaseNotesAsync(["e1"]);

        Assert.Equal(folder.FolderId, (await h.Notes.GetNoteAsync(note.NoteId))!.FolderId);
        Assert.Empty(await h.Store.HeldNoteEntryIdsAsync());
    }

    [Fact]
    public async Task A_page_takes_its_sub_pages_with_it_and_brings_them_back()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var folder = await FolderAsync(h, "Geology");
        var page = await NoteAsync(h, "Rock cycle", folder.FolderId);
        var child = await SubPageAsync(h, "Granite", page);
        var grandchild = await SubPageAsync(h, "Quartz", child);
        var beside = await NoteAsync(h, "Fossils", folder.FolderId);
        var changes = new List<NoteChange>();
        h.Store.Changed += (_, change) => changes.Add(change);

        var snapshot = await h.Store.CaptureNoteAsync(page.NoteId, "e1");

        Assert.Equal(2, snapshot!.ContainedCount);
        Assert.Equal([beside.NoteId], (await h.Notes.GetAllNotesAsync()).Select(n => n.NoteId));
        Assert.Contains(changes, change => change.Kind == NoteChangeKind.Library);
        Assert.Equal(2, (await h.Store.CaptureNoteAsync(page.NoteId, "e1"))!.ContainedCount);

        var restore = await h.Store.RestoreNoteAsync("e1");

        Assert.Equal(TrashRestoreOutcome.Restored, restore.Outcome);
        Assert.Equal(folder.FolderId, restore.DestinationId);
        Assert.Equal(page.NoteId, (await h.Notes.GetNoteAsync(child.NoteId))!.ParentNoteId);
        Assert.Equal(child.NoteId, (await h.Notes.GetNoteAsync(grandchild.NoteId))!.ParentNoteId);
        Assert.Empty(await h.Store.HeldNoteEntryIdsAsync());
    }

    [Fact]
    public async Task The_entry_of_a_page_or_a_folder_is_found_from_the_notes_it_holds()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var folder = await FolderAsync(h, "Geology");
        var page = await NoteAsync(h, "Rock cycle");
        var child = await SubPageAsync(h, "Granite", page);
        var filed = await NoteAsync(h, "Fossils", folder.FolderId);
        await h.Store.CaptureNoteAsync(page.NoteId, "e1");
        await h.FolderTrash.CaptureAsync(folder.FolderId, "e2");

        Assert.Equal("e1", await h.Store.FindNoteEntryAsync(child.NoteId));
        Assert.Equal("e2", await h.Store.FindNoteEntryAsync(filed.NoteId));
        Assert.False(await h.Store.ReleaseNoteAsync(filed.NoteId));
        Assert.Null(await h.Store.FindNoteEntryAsync("nope"));
    }

    [Fact]
    public async Task A_sub_page_in_another_folder_stays_when_its_parent_goes()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var folder = await FolderAsync(h, "Geology");
        var page = await NoteAsync(h, "Rock cycle");
        var elsewhere = await SubPageAsync(h, "Granite", page, folder.FolderId);

        var snapshot = await h.Store.CaptureNoteAsync(page.NoteId, "e1");

        Assert.Equal(0, snapshot!.ContainedCount);
        Assert.NotNull(await h.Notes.GetNoteAsync(elsewhere.NoteId));
    }

    [Fact]
    public async Task A_sub_page_deleted_before_its_parent_keeps_its_own_entry()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var page = await NoteAsync(h, "Rock cycle");
        var child = await SubPageAsync(h, "Granite", page);
        await h.Store.CaptureNoteAsync(child.NoteId, "e1");

        Assert.Equal(0, (await h.Store.CaptureNoteAsync(page.NoteId, "e2"))!.ContainedCount);
        await h.Store.RestoreNoteAsync("e2");

        Assert.NotNull(await h.Notes.GetNoteAsync(page.NoteId));
        Assert.Null(await h.Notes.GetNoteAsync(child.NoteId));
        Assert.Equal(["e1"], await h.Store.HeldNoteEntryIdsAsync());
    }

    [Fact]
    public async Task Sub_pages_come_back_to_the_root_with_their_parent_when_the_folder_went_away()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var folder = await FolderAsync(h, "Geology");
        var page = await NoteAsync(h, "Rock cycle", folder.FolderId);
        var child = await SubPageAsync(h, "Granite", page);
        await h.Store.CaptureNoteAsync(page.NoteId, "e1");
        await h.Folders.DeleteFolderAsync(folder.FolderId);

        Assert.Equal(TrashRestoreOutcome.Rooted, (await h.Store.RestoreNoteAsync("e1")).Outcome);

        Assert.Null((await h.Notes.GetNoteAsync(page.NoteId))!.FolderId);
        Assert.Null((await h.Notes.GetNoteAsync(child.NoteId))!.FolderId);
    }

    [Fact]
    public async Task Purging_a_page_destroys_the_sub_pages_that_went_with_it()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var page = await NoteAsync(h, "Rock cycle");
        await SubPageAsync(h, "Granite", page);
        await h.Store.CaptureNoteAsync(page.NoteId, "e1");

        await h.Store.PurgeNoteAsync("e1");

        Assert.Empty(await IndexAsync(h));
        Assert.False(await h.Store.NoteHoldsAsync("e1"));
    }

    [Fact]
    public async Task Pages_stored_under_each_other_go_and_come_back_once()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var page = await NoteAsync(h, "Rock cycle");
        var child = await SubPageAsync(h, "Granite", page);
        page.ParentNoteId = child.NoteId;
        Assert.True((await h.Notes.SaveNoteAsync(page)).IsSuccess);

        Assert.Equal(1, (await h.Store.CaptureNoteAsync(page.NoteId, "e1"))!.ContainedCount);
        Assert.Equal(TrashRestoreOutcome.Restored, (await h.Store.RestoreNoteAsync("e1")).Outcome);
        Assert.Equal(2, (await h.Notes.GetAllNotesAsync()).Count());
    }

    [Fact]
    public async Task A_folder_takes_its_subtree_with_it()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var top = await FolderAsync(h, "Geology");
        var inner = await FolderAsync(h, "Igneous", top.FolderId);
        var outside = await FolderAsync(h, "Chemistry");
        var a = await NoteAsync(h, "Rock cycle", top.FolderId);
        var b = await NoteAsync(h, "Granite", inner.FolderId);
        var elsewhere = await NoteAsync(h, "Alkali metals", outside.FolderId);
        var root = await NoteAsync(h, "Reading list");

        var snapshot = await h.FolderTrash.CaptureAsync(top.FolderId, "e1");

        Assert.Equal("Geology", snapshot!.Title);
        Assert.Null(snapshot.Origin);
        Assert.Equal(2, snapshot.ContainedCount);

        var visible = (await h.Notes.GetAllNotesAsync()).Select(n => n.NoteId).ToList();
        Assert.Equal(2, visible.Count);
        Assert.Contains(elsewhere.NoteId, visible);
        Assert.Contains(root.NoteId, visible);
        Assert.DoesNotContain(a.NoteId, visible);
        Assert.DoesNotContain(b.NoteId, visible);

        var folders = (await h.Folders.GetAllFoldersAsync()).Select(f => f.FolderId).ToList();
        Assert.Equal(new[] { outside.FolderId }, folders);
    }

    [Fact]
    public async Task A_folder_reports_the_folder_it_would_come_back_to()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var top = await FolderAsync(h, "Science");
        var inner = await FolderAsync(h, "Geology", top.FolderId);
        await NoteAsync(h, "Rock cycle", inner.FolderId);

        var snapshot = await h.FolderTrash.PrepareAsync(inner.FolderId);

        Assert.Equal("Geology", snapshot!.Title);
        Assert.Equal("Science", snapshot.Origin);
        Assert.Equal(1, snapshot.ContainedCount);
        Assert.Null(await h.FolderTrash.PrepareAsync("nope"));
    }

    [Fact]
    public async Task A_folder_leaves_alone_what_another_entry_already_holds()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var top = await FolderAsync(h, "Geology");
        var inner = await FolderAsync(h, "Igneous", top.FolderId);
        var note = await NoteAsync(h, "Granite", inner.FolderId);

        await h.Store.CaptureNoteAsync(note.NoteId, "e1");
        var snapshot = await h.FolderTrash.CaptureAsync(top.FolderId, "e2");

        Assert.Equal(0, snapshot!.ContainedCount);
        await h.FolderTrash.RestoreAsync("e2");
        Assert.Null(await h.Notes.GetNoteAsync(note.NoteId));
        Assert.True(await h.Store.NoteHoldsAsync("e1"));
    }

    [Fact]
    public async Task A_folder_does_not_reach_into_a_subtree_another_entry_holds()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var top = await FolderAsync(h, "Geology");
        var inner = await FolderAsync(h, "Igneous", top.FolderId);
        var deep = await FolderAsync(h, "Basalt", inner.FolderId);

        await h.FolderTrash.CaptureAsync(inner.FolderId, "e1");
        await h.FolderTrash.CaptureAsync(top.FolderId, "e2");

        await h.FolderTrash.RestoreAsync("e2");

        var live = (await h.Folders.GetAllFoldersAsync()).Select(f => f.FolderId).ToList();
        Assert.Equal(new[] { top.FolderId }, live);
        Assert.True(await h.FolderTrash.HoldsAsync("e1"));
        Assert.Contains(deep.FolderId, (await h.Store.HeldFolderIdsAsync()).Keys);
    }

    [Fact]
    public async Task Restoring_a_folder_brings_the_whole_subtree_back()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var science = await FolderAsync(h, "Science");
        var top = await FolderAsync(h, "Geology", science.FolderId);
        var inner = await FolderAsync(h, "Igneous", top.FolderId);
        var note = await NoteAsync(h, "Granite", inner.FolderId);
        await h.FolderTrash.CaptureAsync(top.FolderId, "e1");

        var restore = await h.FolderTrash.RestoreAsync("e1");

        Assert.Equal(TrashRestoreOutcome.Restored, restore.Outcome);
        Assert.Equal(science.FolderId, restore.DestinationId);
        Assert.Equal("Science", restore.DestinationName);

        var folders = (await h.Folders.GetAllFoldersAsync()).ToDictionary(f => f.FolderId, StringComparer.Ordinal);
        Assert.Equal(3, folders.Count);
        Assert.Equal(science.FolderId, folders[top.FolderId].ParentId);
        Assert.Equal(top.FolderId, folders[inner.FolderId].ParentId);
        Assert.Equal(inner.FolderId, (await h.Notes.GetNoteAsync(note.NoteId))!.FolderId);
    }

    [Fact]
    public async Task A_folder_whose_parent_went_away_comes_back_to_the_root()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var science = await FolderAsync(h, "Science");
        var top = await FolderAsync(h, "Geology", science.FolderId);
        await h.FolderTrash.CaptureAsync(top.FolderId, "e1");
        await h.LibraryStore.WriteAsync(async (conn, tx, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "DELETE FROM LibraryFolders WHERE Id = $id;";
            cmd.Parameters.AddWithValue("$id", science.FolderId);
            await cmd.ExecuteNonQueryAsync(ct);
            return true;
        });

        var restore = await h.FolderTrash.RestoreAsync("e1");

        Assert.Equal(TrashRestoreOutcome.Rooted, restore.Outcome);
        var back = (await h.Folders.GetAllFoldersAsync()).Single();
        Assert.Equal(top.FolderId, back.FolderId);
        Assert.Null(back.ParentId);
    }

    [Fact]
    public async Task Purging_a_folder_destroys_the_subtree_and_the_notes_in_it()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var top = await FolderAsync(h, "Geology");
        var inner = await FolderAsync(h, "Igneous", top.FolderId);
        var note = await NoteAsync(h, "Granite", inner.FolderId);
        var kept = await NoteAsync(h, "Reading list");
        await h.FolderTrash.CaptureAsync(top.FolderId, "e1");

        var purge = await h.FolderTrash.PurgeAsync("e1");

        Assert.True(purge.Completed);
        Assert.Empty(purge.BlockingEntryIds);
        Assert.Null(await h.FolderNameAsync(top.FolderId));
        Assert.Null(await h.FolderNameAsync(inner.FolderId));
        Assert.Null((await h.Storage.LoadAsync<Note>($"note_{note.NoteId}")).Value);
        Assert.Equal(new[] { kept.NoteId }, await IndexAsync(h));
        Assert.False(await h.FolderTrash.HoldsAsync("e1"));
    }

    [Fact]
    public async Task A_held_folder_cannot_be_written_over_or_deleted()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var folder = await FolderAsync(h, "Geology");
        await h.FolderTrash.CaptureAsync(folder.FolderId, "e1");

        var saved = await h.Folders.SaveFolderAsync(new NoteFolder { FolderId = folder.FolderId, Name = "Renamed" });
        var deleted = await h.Folders.DeleteFolderAsync(folder.FolderId);

        Assert.False(saved.IsSuccess);
        Assert.False(deleted.IsSuccess);
        Assert.Equal("Geology", await h.FolderNameAsync(folder.FolderId));
    }

    [Fact]
    public async Task A_folder_entry_is_never_mistaken_for_a_note_entry()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var folder = await FolderAsync(h, "Geology");
        await NoteAsync(h, "Granite", folder.FolderId);
        var loose = await NoteAsync(h, "Reading list");

        await h.FolderTrash.CaptureAsync(folder.FolderId, "e1");
        await h.Store.CaptureNoteAsync(loose.NoteId, "e2");

        Assert.True(await h.FolderTrash.HoldsAsync("e1"));
        Assert.False(await h.Store.NoteHoldsAsync("e1"));
        Assert.False(await h.FolderTrash.HoldsAsync("e2"));
        Assert.True(await h.Store.NoteHoldsAsync("e2"));

        Assert.Equal(new[] { "e1" }, await h.FolderTrash.HeldEntryIdsAsync());
        Assert.Equal(new[] { "e2" }, await h.Store.HeldNoteEntryIdsAsync());
    }

    [Fact]
    public async Task Releasing_a_folder_entry_lets_go_of_the_notes_it_marked()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var folder = await FolderAsync(h, "Geology");
        var note = await NoteAsync(h, "Granite", folder.FolderId);
        await h.FolderTrash.CaptureAsync(folder.FolderId, "e1");

        await h.FolderTrash.ReleaseAsync(["e1"]);

        Assert.Single(await h.Folders.GetAllFoldersAsync());
        Assert.Equal(folder.FolderId, (await h.Notes.GetNoteAsync(note.NoteId))!.FolderId);
        Assert.Empty(await h.FolderTrash.HeldEntryIdsAsync());
        Assert.Empty(await h.Store.HeldNoteEntryIdsAsync());
    }

    [Fact]
    public async Task A_library_written_before_the_trash_existed_reads_as_holding_nothing()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var folder = await FolderAsync(h, "Geology");
        var note = await NoteAsync(h, "Granite", folder.FolderId);

        Assert.Null((await h.Storage.LoadAsync<Dictionary<string, string>>(NoteCommitStore.NoteTrashKey)).Value);
        Assert.Empty(await h.Store.HeldNoteIdsAsync());
        Assert.Empty(await h.Store.HeldFolderIdsAsync());
        Assert.Empty(await h.Store.HeldNoteEntryIdsAsync());
        Assert.Empty(await h.FolderTrash.HeldEntryIdsAsync());
        Assert.NotNull(await h.Notes.GetNoteAsync(note.NoteId));
        Assert.Single(await h.Folders.GetAllFoldersAsync());
    }

    private static List<Block> Body(string text, string sid = "aaaaa") =>
        [new Block { Type = BlockType.Text, Sid = sid, Spans = [InlineSpan.Plain(text)] }];

    private static async Task<Note> NoteAsync(
        NoteSidMigrationHarness h, string title, string? folderId = null, string? body = null)
    {
        var note = new Note
        {
            Title = title,
            FolderId = folderId,
            Blocks = body is null ? null : Body(body),
        };

        Assert.True((await h.Notes.SaveNoteAsync(note)).IsSuccess);
        return (await h.Notes.GetNoteAsync(note.NoteId))!;
    }

    private static async Task<Note> SubPageAsync(NoteSidMigrationHarness h, string title, Note parent, string? folderId = null)
    {
        var note = new Note { Title = title, ParentNoteId = parent.NoteId, FolderId = folderId ?? parent.FolderId };
        Assert.True((await h.Notes.SaveNoteAsync(note)).IsSuccess);
        return (await h.Notes.GetNoteAsync(note.NoteId))!;
    }

    private static async Task<NoteFolder> FolderAsync(
        NoteSidMigrationHarness h, string name, string? parentId = null)
    {
        var folder = new NoteFolder { Name = name, ParentId = parentId };
        Assert.True((await h.Folders.SaveFolderAsync(folder)).IsSuccess);
        return folder;
    }

    private static async Task<List<string>> IndexAsync(NoteSidMigrationHarness h) =>
        (await h.Storage.LoadAsync<List<string>>("notes_index")).Value ?? [];
}
