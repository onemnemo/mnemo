using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Trash;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Flashcards.Trash;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Mindmap.Trash;
using Mnemo.Infrastructure.Services.Notes.Trash;
using Mnemo.Infrastructure.Services.Trash;
using Mnemo.Infrastructure.Tests.Widgets;

namespace Mnemo.Infrastructure.Tests.Library;

public sealed class LibraryMigratorTests
{
    private static async Task<LibraryMigrator> MigrateAsync(OldLayoutProfile p)
    {
        var migrator = p.Migrator();
        await migrator.MigrateAsync();
        Assert.True(migrator.IsReady, migrator.FailureMessage);
        return migrator;
    }

    private static async Task<List<string>> FoldersAsync(OldLayoutProfile p) =>
        await p.ListAsync(
            "SELECT Id || '|' || COALESCE(ParentId, '') || '|' || Name || '|' || SortOrder || '|' || COALESCE(TrashId, '') "
            + "FROM LibraryFolders ORDER BY Id;");

    private static Task<string?> NoteFolderOfAsync(OldLayoutProfile p, string noteId) =>
        p.TextAsync("SELECT COALESCE(json_extract(Value, '$.FolderId'), '') FROM Storage WHERE Key = $k;", ("$k", $"note_{noteId}"));

    private static Task<string?> DeckFolderOfAsync(OldLayoutProfile p, string deckId) =>
        p.TextAsync("SELECT COALESCE(FolderId, '') FROM FlashcardDecks WHERE Id = $id;", ("$id", deckId));

    private static Task<string?> MapFolderOfAsync(OldLayoutProfile p, string mapId) =>
        p.TextAsync("SELECT COALESCE(FolderId, '') FROM Mindmaps WHERE Id = $id;", ("$id", mapId));

    // ---- Markers and versions ------------------------------------------------------------------

    [Fact]
    public async Task A_fresh_profile_migrates_without_a_snapshot_and_ends_at_version_two()
    {
        await using var p = await OldLayoutProfile.CreateAsync(oldLayout: false);

        var migrator = await MigrateAsync(p);

        Assert.Null(migrator.SnapshotPath);
        Assert.Equal(1, await p.CountAsync("SELECT COUNT(*) FROM LibrarySchemaVersion WHERE Version = 1;"));
        Assert.Equal(2, await p.CountAsync("SELECT MAX(Version) FROM DbVersion;"));
        Assert.Empty(await FoldersAsync(p));
    }

    [Fact]
    public async Task A_migrated_profile_ends_at_version_two_and_keeps_its_snapshot()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Notes");

        var migrator = await MigrateAsync(p);

        Assert.Equal(2, await p.CountAsync("SELECT MAX(Version) FROM DbVersion;"));
        Assert.Equal(1, await p.CountAsync("SELECT COUNT(*) FROM LibrarySchemaVersion WHERE Version = 1;"));
        Assert.NotNull(migrator.SnapshotPath);
        Assert.True(File.Exists(migrator.SnapshotPath));
        Assert.Equal(14, await p.CountAsync("SELECT MAX(Version) FROM FlashcardSchemaVersion;"));
    }

    [Fact]
    public async Task Running_again_after_it_completed_does_nothing()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Notes");
        await MigrateAsync(p);

        var again = p.Migrator();
        await again.MigrateAsync();

        Assert.True(again.IsReady);
        Assert.Null(again.SnapshotPath);
        Assert.Single(await FoldersAsync(p));
    }

    [Fact]
    public async Task A_provider_on_a_migrated_profile_does_not_stamp_over_version_two()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await MigrateAsync(p);

        var provider = new SqliteStorageProvider(new TestLogger(), p.Path);
        Assert.True((await provider.SaveAsync("probe", "x")).IsSuccess);

        Assert.Equal(2, await p.CountAsync("SELECT MAX(Version) FROM DbVersion;"));
        Assert.Equal(2, await p.CountAsync("SELECT COUNT(*) FROM DbVersion;"));
    }

    // ---- Copying and merging --------------------------------------------------------------------

    [Fact]
    public async Task Folders_from_all_three_modules_move_with_their_ids_and_items_unchanged()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Notes", order: 2);
        await p.DeckFolderAsync("d1", "Decks", order: 3);
        await p.MapFolderAsync("m1", "Maps", order: 4);
        await p.NoteAsync("note", "A note", "n1");
        await p.DeckAsync("deck", "d1");
        var mapId = await p.MapAsync("A map", "m1");

        await MigrateAsync(p);

        Assert.Equal(["d1", "m1", "n1"], await p.ListAsync("SELECT Id FROM LibraryFolders ORDER BY Id;"));
        Assert.Equal("n1", await NoteFolderOfAsync(p, "note"));
        Assert.Equal("d1", await DeckFolderOfAsync(p, "deck"));
        Assert.Equal("m1", await MapFolderOfAsync(p, mapId));
    }

    [Fact]
    public async Task A_note_folder_outside_the_index_is_not_copied_and_the_old_storage_is_gone()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Listed");
        await p.ExecAsync(
            "INSERT INTO Storage (Key, Value) VALUES ('note_folder_stray', '{\"FolderId\":\"stray\",\"Name\":\"Stray\"}');");

        await MigrateAsync(p);

        Assert.Equal(["n1"], await p.ListAsync("SELECT Id FROM LibraryFolders;"));
        Assert.Equal(0, await p.CountAsync("SELECT COUNT(*) FROM Storage WHERE Key LIKE 'note\\_folder%' ESCAPE '\\';"));
        Assert.False(await p.TableExistsAsync("FlashcardFolders"));
        Assert.False(await p.TableExistsAsync("MindmapFolders"));
    }

    [Fact]
    public async Task Same_named_folders_from_different_modules_become_one_and_their_items_follow()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Biology");
        await p.DeckFolderAsync("d1", "  biology ");
        await p.MapFolderAsync("m1", "BIOLOGY");
        await p.NoteAsync("note", "N", "n1");
        await p.DeckAsync("deck", "d1");
        var mapId = await p.MapAsync("M", "m1");

        await MigrateAsync(p);

        var folder = Assert.Single(await FoldersAsync(p));
        Assert.StartsWith("n1|", folder);
        Assert.Equal("n1", await NoteFolderOfAsync(p, "note"));
        Assert.Equal("n1", await DeckFolderOfAsync(p, "deck"));
        Assert.Equal("n1", await MapFolderOfAsync(p, mapId));
    }

    [Fact]
    public async Task Merging_runs_top_down_so_the_children_of_merged_folders_merge_too()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Biology");
        await p.NoteFolderAsync("n2", "Cells", "n1");
        await p.DeckFolderAsync("d1", "Biology");
        await p.DeckFolderAsync("d2", "Cells", "d1");
        await p.DeckFolderAsync("d3", "Only decks", "d1");
        await p.MapFolderAsync("m1", "Biology");
        await p.MapFolderAsync("m2", "Cells", "m1");
        await p.DeckAsync("deck", "d2");
        var mapId = await p.MapAsync("M", "m2");

        await MigrateAsync(p);

        Assert.Equal(
            ["d3>n1", "n1>", "n2>n1"],
            await p.ListAsync("SELECT Id || '>' || COALESCE(ParentId, '') FROM LibraryFolders ORDER BY Id;"));
        Assert.Equal("n2", await DeckFolderOfAsync(p, "deck"));
        Assert.Equal("n2", await MapFolderOfAsync(p, mapId));
    }

    [Fact]
    public async Task A_name_one_module_already_holds_twice_is_left_alone()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Bio");
        await p.NoteFolderAsync("n2", "Bio");
        await p.DeckFolderAsync("d1", "Bio");

        await MigrateAsync(p);

        Assert.Equal(3, (await FoldersAsync(p)).Count);
    }

    [Fact]
    public async Task Names_that_differ_only_in_unicode_composition_merge()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Café");
        await p.DeckFolderAsync("d1", "Café");

        await MigrateAsync(p);

        Assert.Single(await FoldersAsync(p));
    }

    [Fact]
    public async Task A_trashed_folder_never_merges_with_a_live_one()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Biology");
        await p.DeckFolderAsync("d1", "Biology", heldBy: "e1");
        await p.DeckAsync("deck", "d1", heldBy: "e1");

        await MigrateAsync(p);

        var folders = await FoldersAsync(p);
        Assert.Equal(2, folders.Count);
        Assert.Contains("d1||Biology|1|e1", folders);
        Assert.Equal("d1", await DeckFolderOfAsync(p, "deck"));
    }

    [Fact]
    public async Task Trashed_and_held_items_in_a_merged_away_folder_move_to_the_winner()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Biology");
        await p.DeckFolderAsync("d1", "Biology");
        await p.MapFolderAsync("m1", "Biology");
        await p.DeckAsync("held-deck", "d1", heldBy: "e-deck", cards: 2);
        var heldMap = await p.MapAsync("Held", "m1", heldBy: "e-map");
        await p.NoteAsync("heldnote", "H", "n1", heldBy: "e-note");

        await MigrateAsync(p);

        Assert.Equal("n1", await DeckFolderOfAsync(p, "held-deck"));
        Assert.Equal("n1", await MapFolderOfAsync(p, heldMap));
        Assert.Equal("n1", await NoteFolderOfAsync(p, "heldnote"));
        Assert.Equal("e-deck", await p.TextAsync("SELECT TrashId FROM FlashcardDecks WHERE Id = 'held-deck';"));
        Assert.Equal("e-map", await p.TextAsync("SELECT TrashId FROM Mindmaps WHERE Id = $id;", ("$id", heldMap)));
    }

    [Fact]
    public async Task Folder_order_within_a_parent_is_notes_then_decks_then_maps()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.MapFolderAsync("m1", "Maps", order: 0);
        await p.DeckFolderAsync("d1", "Decks", order: 0);
        await p.DeckFolderAsync("d2", "More decks", order: 1);
        await p.NoteFolderAsync("n1", "Notes", order: 5);

        await MigrateAsync(p);

        Assert.Equal(["n1", "d1", "d2", "m1"], await p.ListAsync("SELECT Id FROM LibraryFolders ORDER BY SortOrder;"));
    }

    // ---- Cycles ---------------------------------------------------------------------------------

    [Fact]
    public async Task A_loop_in_the_deck_folders_is_cut_at_the_lowest_id_and_everything_stays_reachable()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.ExecAsync("PRAGMA foreign_keys = OFF;");
        await p.DeckFolderAsync("a", "A", "b");
        await p.DeckFolderAsync("b", "B", "a");
        await p.DeckFolderAsync("c", "C", "b");
        await p.DeckFolderAsync("self", "Self", "self");
        await p.DeckAsync("deck", "c");

        await MigrateAsync(p);

        Assert.Equal(
            ["a>", "b>a", "c>b", "self>"],
            await p.ListAsync("SELECT Id || '>' || COALESCE(ParentId, '') FROM LibraryFolders ORDER BY Id;"));
        Assert.Equal("c", await DeckFolderOfAsync(p, "deck"));
    }

    // ---- The decks table rebuild ---------------------------------------------------------------

    [Fact]
    public async Task Rebuilding_the_decks_table_keeps_every_fact_card_schedule_and_review()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.DeckFolderAsync("d1", "Decks");
        await p.DeckAsync("deck-1", "d1", cards: 3);
        await p.DeckAsync("deck-2", null, cards: 2);

        var before = new[]
        {
            await p.CountAsync("SELECT COUNT(*) FROM FlashcardCards;"),
            await p.CountAsync("SELECT COUNT(*) FROM FlashcardFacts;"),
            await p.CountAsync("SELECT COUNT(*) FROM FlashcardScheduling;"),
            await p.CountAsync("SELECT COUNT(*) FROM FlashcardReviews;"),
            await p.CountAsync("SELECT COUNT(*) FROM FlashcardDecks;"),
        };
        Assert.Equal(5, before[0]);
        Assert.Equal(1, await p.CountAsync("SELECT COUNT(*) FROM pragma_foreign_key_list('FlashcardDecks') WHERE \"table\" = 'FlashcardFolders';"));

        await MigrateAsync(p);

        var after = new[]
        {
            await p.CountAsync("SELECT COUNT(*) FROM FlashcardCards;"),
            await p.CountAsync("SELECT COUNT(*) FROM FlashcardFacts;"),
            await p.CountAsync("SELECT COUNT(*) FROM FlashcardScheduling;"),
            await p.CountAsync("SELECT COUNT(*) FROM FlashcardReviews;"),
            await p.CountAsync("SELECT COUNT(*) FROM FlashcardDecks;"),
        };
        Assert.Equal(before, after);
        Assert.Equal(0, await p.CountAsync("SELECT COUNT(*) FROM pragma_foreign_key_list('FlashcardDecks') WHERE \"table\" = 'FlashcardFolders';"));
        Assert.Equal("d1", await DeckFolderOfAsync(p, "deck-1"));
        Assert.Equal(1, await p.CountAsync("SELECT COUNT(*) FROM pragma_foreign_key_list('FlashcardDecks') WHERE \"table\" = 'FlashcardPresets';"));
        Assert.Equal(0, await p.CountAsync("SELECT COUNT(*) FROM pragma_foreign_key_check('FlashcardCards');"));
        Assert.Equal(3, await p.CountAsync("SELECT COUNT(*) FROM FlashcardCards WHERE DeckId = 'deck-1';"));
        Assert.Equal(2, await p.CountAsync("SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name IN ('IX_Decks_Trash', 'IX_Decks_Live');"));
    }

    [Fact]
    public async Task The_rebuilt_decks_table_matches_the_one_a_fresh_profile_gets()
    {
        await using var fresh = await OldLayoutProfile.CreateAsync(oldLayout: false);
        await using var old = await OldLayoutProfile.CreateAsync();
        await MigrateAsync(old);

        var columns = "SELECT name || ':' || type || ':' || \"notnull\" || ':' || COALESCE(dflt_value, '') FROM pragma_table_info('FlashcardDecks') ORDER BY cid;";
        Assert.Equal(await fresh.ListAsync(columns), await old.ListAsync(columns));
    }

    // ---- Failure ---------------------------------------------------------------------------------

    [Fact]
    public async Task A_failure_rolls_everything_back_leaves_the_old_layout_and_keeps_the_gate_closed()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Notes");
        await p.DeckFolderAsync("d1", "Decks");
        await p.MapFolderAsync("m1", "Maps");
        await p.DeckAsync("deck", "d1", cards: 2);

        var migrator = p.Migrator();
        migrator.BeforeCommit = (_, _, _) => throw new InvalidOperationException("boom");
        await migrator.MigrateAsync();

        Assert.False(migrator.IsReady);
        Assert.Contains("boom", migrator.FailureMessage);
        Assert.NotNull(migrator.SnapshotPath);
        Assert.Contains(migrator.SnapshotPath!, migrator.FailureMessage);

        Assert.Equal(0, await p.CountAsync("SELECT COUNT(*) FROM LibraryFolders;"));
        Assert.Equal(0, await p.CountAsync("SELECT COUNT(*) FROM LibrarySchemaVersion;"));
        Assert.Equal(1, await p.CountAsync("SELECT MAX(Version) FROM DbVersion;"));
        Assert.True(await p.TableExistsAsync("FlashcardFolders"));
        Assert.True(await p.TableExistsAsync("MindmapFolders"));
        Assert.Equal(1, await p.CountAsync("SELECT COUNT(*) FROM Storage WHERE Key = 'note_folders_index';"));
        Assert.Equal(1, await p.CountAsync("SELECT COUNT(*) FROM pragma_foreign_key_list('FlashcardDecks') WHERE \"table\" = 'FlashcardFolders';"));
        Assert.Equal(2, await p.CountAsync("SELECT COUNT(*) FROM FlashcardCards;"));
        Assert.Equal("d1", await DeckFolderOfAsync(p, "deck"));

        migrator.BeforeCommit = null;
        await migrator.MigrateAsync();
        Assert.True(migrator.IsReady, migrator.FailureMessage);
        Assert.Equal(3, await p.CountAsync("SELECT COUNT(*) FROM LibraryFolders;"));
    }

    [Fact]
    public async Task Restoring_an_old_layout_database_runs_the_migration_again()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("n1", "Notes");
        await p.DeckFolderAsync("d1", "Decks");
        var first = await MigrateAsync(p);
        var snapshot = first.SnapshotPath!;

        // What a restore of an old backup does: the file is replaced by a copy from before.
        await using (var source = new SqliteConnection($"Data Source={snapshot};Pooling=False"))
        {
            await source.OpenAsync();
            await using var target = new SqliteConnection($"Data Source={p.Path};Pooling=False");
            await target.OpenAsync();
            source.BackupDatabase(target);
        }

        SqliteTestPools.ClearPoolFor(p.Path);
        Assert.True(await p.TableExistsAsync("FlashcardFolders"));
        Assert.Equal(0, await p.CountAsync("SELECT COUNT(*) FROM LibrarySchemaVersion;"));

        var again = p.Migrator();
        await again.MigrateAsync();

        Assert.True(again.IsReady, again.FailureMessage);
        Assert.Equal(2, (await FoldersAsync(p)).Count);
        Assert.False(await p.TableExistsAsync("FlashcardFolders"));
    }

    // ---- The trash ---------------------------------------------------------------------------------

    [Fact]
    public async Task Folders_in_the_trash_before_the_move_stay_in_the_trash_and_restore_into_the_right_folder()
    {
        await using var p = await OldLayoutProfile.CreateAsync();
        await p.NoteFolderAsync("N1", "Held notes", heldBy: "E1");
        await p.NoteAsync("heldnote", "H", "N1", heldBy: "E1");
        await p.DeckFolderAsync("D1", "Held decks", heldBy: "E2");
        await p.DeckAsync("held-deck", "D1", heldBy: "E2", cards: 2);
        await p.MapFolderAsync("M1", "Held maps", heldBy: "E3");
        var heldMap = await p.MapAsync("Held", "M1", heldBy: "E3");
        await p.NoteFolderAsync("live", "Live");
        await p.NoteAsync("live-note", "L", "live");
        await p.LedgerAsync("E1", "note-folder", "N1", "Held notes");
        await p.LedgerAsync("E2", "deck-folder", "D1", "Held decks");
        await p.LedgerAsync("E3", "mindmap-folder", "M1", "Held maps");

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

        var listing = await trash.ListAsync(new TrashListQuery(Limit: 50));
        Assert.Equal(["E1", "E2", "E3"], listing.Entries.Select(e => e.Entry.Id).Order().ToList());
        Assert.All(listing.Entries, e => Assert.Equal(LibraryFolderTrashSource.TrashKind, e.Entry.Kind));

        Assert.Equal("E1", await p.TextAsync("SELECT json_extract(Value, '$.heldnote') FROM Storage WHERE Key = 'notes_trash';"));
        Assert.Equal("E2", await p.TextAsync("SELECT TrashId FROM FlashcardDecks WHERE Id = 'held-deck';"));
        Assert.Equal(2, await p.CountAsync("SELECT COUNT(*) FROM FlashcardCards WHERE TrashId = 'E2';"));
        Assert.Equal("E3", await p.TextAsync("SELECT TrashId FROM Mindmaps WHERE Id = $id;", ("$id", heldMap)));
        Assert.Equal(["live"], await p.ListAsync("SELECT Id FROM LibraryFolders WHERE TrashId IS NULL;"));

        var results = await trash.RestoreAsync(["E1", "E2", "E3"]);

        Assert.All(results, r => Assert.Equal(TrashRestoreOutcome.Restored, r.Outcome));
        Assert.Equal(4, await p.CountAsync("SELECT COUNT(*) FROM LibraryFolders WHERE TrashId IS NULL;"));
        Assert.Equal("N1", await NoteFolderOfAsync(p, "heldnote"));
        Assert.Equal(0, await p.CountAsync("SELECT COUNT(*) FROM json_each((SELECT Value FROM Storage WHERE Key = 'notes_trash'));"));
        Assert.Equal("D1", await DeckFolderOfAsync(p, "held-deck"));
        Assert.Equal(0, await p.CountAsync("SELECT COUNT(*) FROM FlashcardDecks WHERE TrashId IS NOT NULL;"));
        Assert.Equal(2, await p.CountAsync("SELECT COUNT(*) FROM FlashcardCards WHERE TrashId IS NULL AND DeckId = 'held-deck';"));
        Assert.Equal("M1", await MapFolderOfAsync(p, heldMap));
        Assert.Equal(0, await p.CountAsync("SELECT COUNT(*) FROM Mindmaps WHERE TrashId IS NOT NULL;"));
    }
}
