using Mnemo.Core.Models.Trash;
using Mnemo.Infrastructure.Services.Flashcards.Trash;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Mindmap.Trash;
using Mnemo.Infrastructure.Services.Notes.Trash;
using Mnemo.Infrastructure.Services.Trash;

namespace Mnemo.Infrastructure.Tests.Library;

/// <summary>Layouts the move must carry over without losing anything, or refuse without changing anything.</summary>
public sealed class LibraryMigratorHazardTests
{
    private static async Task<LibraryMigrator> MigrateAsync(OldLayoutProfile p)
    {
        var migrator = p.Migrator();
        await migrator.MigrateAsync();
        Assert.True(migrator.IsReady, migrator.FailureMessage);
        return migrator;
    }

    private static Task<string?> FolderIdByNameAsync(OldLayoutProfile p, string name) =>
        p.TextAsync("SELECT Id FROM LibraryFolders WHERE Name = $n;", ("$n", name));

    // ---- Ids two modules both used -----------------------------------------------------------

    [Fact]
    public async Task A_folder_id_used_by_two_modules_gives_the_later_folder_a_new_id_and_every_reference_follows()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("X", "Biology");
        await p.NoteAsync("note", "N", "X");
        await p.DeckFolderAsync("X", "Cells", heldBy: "E1");
        await p.DeckFolderAsync("Y", "Inner", "X", heldBy: "E1");
        await p.DeckAsync("held-deck", "X", heldBy: "E1", cards: 2);
        await p.DeckAsync("inner-deck", "Y", heldBy: "E1");
        await p.MapFolderAsync("X", "Maps");
        var map = await p.MapAsync("M", "X");
        await p.LedgerAsync("E1", "deck-folder", "X", "Cells");

        await MigrateAsync(p);

        var cells = (await FolderIdByNameAsync(p, "Cells"))!;
        var maps = (await FolderIdByNameAsync(p, "Maps"))!;
        Assert.Equal(4, await p.CountAsync("SELECT COUNT(*) FROM LibraryFolders;"));
        Assert.Equal("X", await FolderIdByNameAsync(p, "Biology"));
        Assert.NotEqual("X", cells);
        Assert.NotEqual("X", maps);
        Assert.NotEqual(cells, maps);

        Assert.Equal("X", await p.TextAsync("SELECT json_extract(Value, '$.FolderId') FROM Storage WHERE Key = 'note_note';"));
        Assert.Equal(cells, await p.TextAsync("SELECT FolderId FROM FlashcardDecks WHERE Id = 'held-deck';"));
        Assert.Equal("E1", await p.TextAsync("SELECT TrashId FROM FlashcardDecks WHERE Id = 'held-deck';"));
        Assert.Equal(cells, await p.TextAsync("SELECT ParentId FROM LibraryFolders WHERE Id = 'Y';"));
        Assert.Equal("Y", await p.TextAsync("SELECT FolderId FROM FlashcardDecks WHERE Id = 'inner-deck';"));
        Assert.Equal(maps, await p.TextAsync("SELECT FolderId FROM Mindmaps WHERE Id = $id;", ("$id", map)));
        Assert.Equal("E1", await p.TextAsync("SELECT TrashId FROM LibraryFolders WHERE Id = $id;", ("$id", cells)));
        Assert.Equal(
            $"{LibraryFolderTrashSource.TrashKind}|{cells}",
            await p.TextAsync("SELECT Kind || '|' || ItemId FROM TrashEntries WHERE Id = 'E1';"));
    }

    [Fact]
    public async Task A_trashed_folder_that_shared_an_id_stays_in_the_trash_through_the_first_reconcile()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("X", "Biology");
        await p.DeckFolderAsync("X", "Cells", heldBy: "E1");
        await p.DeckAsync("held-deck", "X", heldBy: "E1", cards: 2);
        await p.LedgerAsync("E1", "deck-folder", "X", "Cells");

        await MigrateAsync(p);

        await using var library = new LibraryStore(p.Logger, p.Path);
        using var trash = new TrashService(
            new TrashStore(p.TrashDatabase),
            new TrashSourceRegistry([
                new NoteTrashSource(p.Notes),
                new FlashcardDeckTrashSource(p.Flashcards),
                new FlashcardFactTrashSource(p.Flashcards),
                new FlashcardCardTrashSource(p.Flashcards),
                new MindmapTrashSource(p.Maps),
                new LibraryFolderTrashSource(library),
            ]),
            p.Logger);
        await trash.ReconcileAsync();

        var entry = Assert.Single((await trash.ListAsync(new TrashListQuery(Limit: 50))).Entries);
        Assert.Equal("E1", entry.Entry.Id);
        Assert.Equal("E1", await p.TextAsync("SELECT TrashId FROM FlashcardDecks WHERE Id = 'held-deck';"));
        Assert.Equal(2, await p.CountAsync("SELECT COUNT(*) FROM FlashcardCards WHERE TrashId = 'E1';"));
        Assert.Equal(1, await p.CountAsync("SELECT COUNT(*) FROM LibraryFolders WHERE TrashId = 'E1';"));
    }

    [Fact]
    public async Task Two_live_folders_with_one_id_and_one_name_merge_into_that_id()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("X", "Biology");
        await p.DeckFolderAsync("X", "Biology");
        await p.DeckAsync("deck", "X");

        await MigrateAsync(p);

        Assert.Equal(["X"], await p.ListAsync("SELECT Id FROM LibraryFolders;"));
        Assert.Equal("X", await p.TextAsync("SELECT FolderId FROM FlashcardDecks WHERE Id = 'deck';"));
    }

    // ---- Merge shapes ----------------------------------------------------------------------------

    [Fact]
    public async Task A_trashed_child_of_a_merged_away_folder_moves_to_the_winner_and_stays_trashed()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Bio");
        await p.DeckFolderAsync("d1", "Bio");
        await p.DeckFolderAsync("d2", "Sub", "d1", heldBy: "E1");
        await p.DeckAsync("deck", "d2", heldBy: "E1");

        await MigrateAsync(p);

        Assert.Equal(["d2|n1|E1", "n1||"], await p.ListAsync(
            "SELECT Id || '|' || COALESCE(ParentId, '') || '|' || COALESCE(TrashId, '') FROM LibraryFolders ORDER BY Id;"));
        Assert.Equal("d2", await p.TextAsync("SELECT FolderId FROM FlashcardDecks WHERE Id = 'deck';"));
    }

    [Fact]
    public async Task Sibling_order_after_a_merge_is_unbroken_and_keeps_notes_then_decks_then_maps()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Bio", order: 0);
        await p.NoteFolderAsync("nA", "A", "n1", order: 0);
        await p.DeckFolderAsync("d1", "Bio", order: 0);
        await p.DeckFolderAsync("dB", "B", "d1", order: 0);
        await p.DeckFolderAsync("d2", "Zed", order: 1);
        await p.MapFolderAsync("m1", "Maps", order: 0);

        await MigrateAsync(p);

        Assert.Equal(["n1:0", "d2:1", "m1:2"], await p.ListAsync(
            "SELECT Id || ':' || SortOrder FROM LibraryFolders WHERE ParentId IS NULL ORDER BY SortOrder;"));
        Assert.Equal(["nA:0", "dB:1"], await p.ListAsync(
            "SELECT Id || ':' || SortOrder FROM LibraryFolders WHERE ParentId = 'n1' ORDER BY SortOrder;"));
    }

    // ---- The ledger ---------------------------------------------------------------------------------

    [Fact]
    public async Task Prepared_and_purging_folder_entries_keep_their_state_and_move_to_the_new_kind()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.DeckFolderAsync("D1", "Half done");
        await p.DeckFolderAsync("D2", "Going", heldBy: "E2");
        await p.LedgerAsync("E1", "deck-folder", "D1", "Half done", state: "prepared");
        await p.LedgerAsync("E2", "deck-folder", "D2", "Going", state: "purging");

        await MigrateAsync(p);

        Assert.Equal(
            [$"E1|{LibraryFolderTrashSource.TrashKind}|D1|prepared", $"E2|{LibraryFolderTrashSource.TrashKind}|D2|purging"],
            await p.ListAsync("SELECT Id || '|' || Kind || '|' || ItemId || '|' || State FROM TrashEntries ORDER BY Id;"));
        Assert.Equal(["D1|", "D2|E2"], await p.ListAsync(
            "SELECT Id || '|' || COALESCE(TrashId, '') FROM LibraryFolders ORDER BY Id;"));
    }

    // ---- Refusing --------------------------------------------------------------------------------------

    [Fact]
    public async Task A_note_folder_row_that_cannot_be_read_stops_the_move_and_changes_nothing()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Notes");
        await p.NoteFolderAsync("n2", "Broken");
        await p.NoteAsync("held", "H", "n2", heldBy: "E1");
        await p.ExecAsync("UPDATE Storage SET Value = '[not json' WHERE Key = 'note_folder_n2';");

        var migrator = p.Migrator();
        await migrator.MigrateAsync();

        Assert.False(migrator.IsReady);
        Assert.Contains("n2", migrator.FailureMessage);
        Assert.Equal(0, await p.CountAsync("SELECT COUNT(*) FROM LibraryFolders;"));
        Assert.Equal(1, await p.CountAsync("SELECT COUNT(*) FROM Storage WHERE Key = 'note_folder_n2';"));
        Assert.True(await p.TableExistsAsync("FlashcardFolders"));
    }

    [Fact]
    public async Task A_decks_column_this_version_does_not_know_stops_the_move_and_changes_nothing()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.DeckFolderAsync("d1", "Decks");
        await p.DeckAsync("deck", "d1", cards: 1);
        await p.ExecAsync("ALTER TABLE FlashcardDecks ADD COLUMN FutureThing TEXT;");

        var migrator = p.Migrator();
        await migrator.MigrateAsync();

        Assert.False(migrator.IsReady);
        Assert.Contains("FutureThing", migrator.FailureMessage);
        Assert.Equal(1, await p.CountAsync("SELECT COUNT(*) FROM pragma_table_info('FlashcardDecks') WHERE name = 'FutureThing';"));
        Assert.Equal(1, await p.CountAsync("SELECT COUNT(*) FROM FlashcardCards;"));
        Assert.True(await p.TableExistsAsync("FlashcardFolders"));
        Assert.Equal(0, await p.CountAsync("SELECT COUNT(*) FROM LibrarySchemaVersion;"));
    }

    [Fact]
    public async Task Every_index_on_the_decks_table_is_recreated_after_the_rebuild()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.DeckFolderAsync("d1", "Decks");
        await p.DeckAsync("deck", "d1");
        await p.ExecAsync("CREATE INDEX IX_Decks_Custom ON FlashcardDecks(Name);");

        await MigrateAsync(p);

        Assert.Equal(1, await p.CountAsync(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = 'IX_Decks_Custom' AND tbl_name = 'FlashcardDecks';"));
        Assert.Equal(1, await p.CountAsync("SELECT COUNT(*) FROM sqlite_master WHERE name = 'IX_Decks_Live';"));
    }

    // ---- The snapshot ----------------------------------------------------------------------------------

    [Fact]
    public async Task Failing_twice_in_a_row_reuses_the_snapshot_instead_of_writing_another()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Notes");
        await p.DeckFolderAsync("d1", "Decks");

        var migrator = p.Migrator();
        migrator.BeforeCommit = (_, _, _) => throw new InvalidOperationException("boom");
        await migrator.MigrateAsync();
        var first = migrator.SnapshotPath;
        await migrator.MigrateAsync();

        Assert.NotNull(first);
        Assert.Equal(first, migrator.SnapshotPath);
        Assert.Single(Directory.GetFiles(Path.GetDirectoryName(first)!, "mnemo-pre-library-*.db"));
    }

    [Fact]
    public async Task A_changed_database_gets_a_new_snapshot_and_only_the_newest_is_kept()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Notes");

        var migrator = p.Migrator();
        migrator.BeforeCommit = (_, _, _) => throw new InvalidOperationException("boom");
        await migrator.MigrateAsync();
        var first = migrator.SnapshotPath!;
        File.SetLastWriteTimeUtc(first, DateTime.UtcNow.AddMinutes(-5));
        await p.NoteFolderAsync("n2", "More");

        await migrator.MigrateAsync();

        Assert.Single(Directory.GetFiles(Path.GetDirectoryName(first)!, "mnemo-pre-library-*.db"));
        Assert.True(File.GetLastWriteTimeUtc(migrator.SnapshotPath!) > DateTime.UtcNow.AddMinutes(-1));
    }
}
