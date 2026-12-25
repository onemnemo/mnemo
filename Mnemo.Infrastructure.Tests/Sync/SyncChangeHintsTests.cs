using System.Globalization;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Sync.Tests;
using Mnemo.Sync;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Flashcards.Trash;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Mindmap;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Sync.Adapters;
using Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;
using Mnemo.Sync.Engine;
using Mnemo.Infrastructure.Tests.Library;
using Mnemo.Infrastructure.Tests.Mindmap;
using Mnemo.Infrastructure.Tests.Notes;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class SyncChangeHintsTests : IDisposable
{
    private readonly string _directory = Path.Combine(Path.GetTempPath(), "mnemo-hint-tests", Guid.NewGuid().ToString("N"));

    public SyncChangeHintsTests() => Directory.CreateDirectory(_directory);

    public void Dispose()
    {
        try
        {
            Directory.Delete(_directory, recursive: true);
        }
        catch (IOException)
        {
            // A leftover scratch directory does not fail the test.
        }
    }

    private sealed class RecordingHints : ISyncChangeHints
    {
        public List<(string Kind, string? Id)> Seen { get; } = new();

        public void Changed(string kind, string? entityId = null) => Seen.Add((kind, entityId));

        public List<(string Kind, string? Id)> Of(string kind) => Seen.Where(h => h.Kind == kind).ToList();
    }

    private sealed class ThrowingHints : ISyncChangeHints
    {
        public void Changed(string kind, string? entityId = null) => throw new InvalidOperationException("hint receiver broke");
    }

    private async Task<NoteCommitStore> NewNoteStoreAsync(ISyncChangeHints hints)
    {
        var logger = new RecordingLogger();
        var store = new NoteCommitStore(logger, Db(), hints: hints);
        await new DatabaseStore(store, logger).InitializeAsync();
        return store;
    }

    private string Db() => Path.Combine(_directory, Guid.NewGuid().ToString("N") + ".db");

    private static readonly (string, string?) AllFolders = (NoteFolderSyncAdapter.KindName, null);

    private static (string, string?) NoteHint(string id) => (NoteSyncAdapter.KindName, id);

    // ---- SyncHints ---------------------------------------------------------------------------------

    [Fact]
    public void Discard_drops_only_the_named_ids_and_keeps_a_whole_kind()
    {
        var hints = new SyncHints();
        hints.Changed("note", "n1");
        hints.Changed("note", "n2");
        hints.Changed("row");

        var upTo = hints.Sequence;
        hints.Discard("note", new[] { "n1" }, upTo);
        hints.Discard("row", new[] { "r1" }, upTo);
        hints.Discard("absent", new[] { "x" }, upTo);

        var taken = hints.Take();
        Assert.Equal(new[] { "n2" }, taken["note"]!);
        Assert.Null(taken["row"]);
        Assert.False(taken.ContainsKey("absent"));
    }

    [Fact]
    public void Discarding_every_hinted_id_leaves_no_hint()
    {
        var hints = new SyncHints();
        hints.Changed("note", "n1");

        hints.Discard("note", new[] { "n1" }, hints.Sequence);

        Assert.False(hints.Any);
    }

    [Fact]
    public void An_edit_hinted_after_the_run_applied_survives_the_discard()
    {
        var hints = new SyncHints();
        hints.Changed("note", "n1");
        hints.Take();
        // The run applies n1 and that raises a hint. It reads the sequence after its applies.
        hints.Changed("note", "n1");
        var applied = hints.Sequence;
        // The user edits n1 before the run ends.
        hints.Changed("note", "n1");

        hints.Discard("note", new[] { "n1" }, applied);

        Assert.Equal(new[] { "n1" }, hints.Take()["note"]!);
    }

    // ---- Notes -------------------------------------------------------------------------------------

    [Fact]
    public async Task A_note_commit_hints_its_id_and_a_stale_one_hints_nothing()
    {
        var hints = new RecordingHints();
        await using var store = await NewNoteStoreAsync(hints);
        var put = await store.PutAsync(new Note { NoteId = "n1", Title = "T" });
        hints.Seen.Clear();

        await store.CommitAsync("n1", null, put.Ver, "r1");
        await store.CommitAsync("n1", null, put.Ver, "r2");

        Assert.Equal(new[] { NoteHint("n1") }, hints.Seen);
    }

    [Fact]
    public async Task A_tag_edit_hints_and_announces_the_note_only_when_its_tags_change()
    {
        var hints = new RecordingHints();
        await using var store = await NewNoteStoreAsync(hints);
        await store.PutAsync(new Note { NoteId = "n1", Title = "T", Tags = ["a"] });
        hints.Seen.Clear();
        var changes = new List<NoteChange>();
        store.Changed += (_, change) => changes.Add(change);

        Assert.Equal(NoteCommitOutcome.Applied, (await store.EditTagsAsync("n1", ["A"], ["gone"])).Outcome);
        Assert.Equal(NoteCommitOutcome.Applied, (await store.RenameTagAsync("n1", "gone", "b")).Outcome);
        Assert.Empty(hints.Seen);
        Assert.Empty(changes);

        await store.EditTagsAsync("n1", ["b"], []);
        await store.RenameTagAsync("n1", "b", "c");

        Assert.Equal(new[] { NoteHint("n1"), NoteHint("n1") }, hints.Seen);
        Assert.Equal(2, changes.Count);
    }

    [Fact]
    public async Task Metadata_and_delete_hint_the_note()
    {
        var hints = new RecordingHints();
        await using var store = await NewNoteStoreAsync(hints);
        await store.PutAsync(new Note { NoteId = "n1", Title = "T" });
        hints.Seen.Clear();

        await store.UpdateMetadataAsync("n1", new NoteMetadata("Renamed", null, null, 0, false, null, null, null, Array.Empty<string>(), string.Empty));
        await store.DeleteAsync("n1");

        Assert.Equal(new[] { NoteHint("n1"), NoteHint("n1") }, hints.Seen);
    }

    [Fact]
    public async Task Library_folder_writes_hint_the_folders_and_folder_trash_hints_every_item_kind()
    {
        var hints = new RecordingHints();
        await using var profile = await OldLayoutProfile.CreateAsync(oldLayout: false);
        await using var library = new LibraryStore(profile.Logger, profile.Path, hints);
        var folders = new LibraryFolderService(library);
        var source = new LibraryFolderTrashSource(library, profile.Notes);

        var folder = (await folders.CreateAsync("F", null)).Value!.Id;
        Assert.Equal(new[] { AllFolders }, hints.Seen);
        await profile.NoteAsync("n1", "N", folder);
        hints.Seen.Clear();

        await source.CaptureAsync(folder, "e1");

        Assert.Contains(AllFolders, hints.Seen);
        Assert.Contains((NoteSyncAdapter.KindName, (string?)null), hints.Seen);
        Assert.Contains((MindmapSyncAdapter.KindName, (string?)null), hints.Seen);
        Assert.Contains((FlashcardSyncKinds.Deck, (string?)null), hints.Seen);

        hints.Seen.Clear();
        await source.RestoreAsync("e1");

        Assert.Contains(AllFolders, hints.Seen);
        Assert.Contains((NoteSyncAdapter.KindName, (string?)null), hints.Seen);
    }

    [Fact]
    public async Task A_refused_folder_move_hints_nothing()
    {
        var hints = new RecordingHints();
        await using var profile = await OldLayoutProfile.CreateAsync(oldLayout: false);
        await using var library = new LibraryStore(profile.Logger, profile.Path, hints);
        var notes = new Mnemo.Infrastructure.Services.NoteFolderService(library);
        await notes.SaveFolderAsync(new NoteFolder { FolderId = "x", Name = "X" });
        await notes.SaveFolderAsync(new NoteFolder { FolderId = "y", Name = "Y", ParentId = "x" });
        hints.Seen.Clear();

        var moved = await notes.SaveFolderAsync(new NoteFolder { FolderId = "x", Name = "X", ParentId = "y" });

        Assert.False(moved.IsSuccess);
        Assert.Empty(hints.Seen);
    }

    [Fact]
    public async Task Purging_and_releasing_notes_hint_what_they_held()
    {
        var hints = new RecordingHints();
        await using var store = await NewNoteStoreAsync(hints);
        await store.PutAsync(new Note { NoteId = "n1" });
        await store.PutAsync(new Note { NoteId = "n2" });
        await store.CaptureNoteAsync("n1", "e1");
        await store.CaptureNoteAsync("n2", "e2");

        hints.Seen.Clear();
        await store.PurgeNoteAsync("e1");
        Assert.Equal(new[] { NoteHint("n1") }, hints.Seen);

        hints.Seen.Clear();
        await store.ReleaseNotesAsync(new[] { "e2" });
        Assert.Equal(new[] { NoteHint("n2") }, hints.Seen);
    }

    [Fact]
    public async Task A_library_write_that_hints_and_then_fails_leaks_no_hint()
    {
        var hints = new RecordingHints();
        await using var library = new LibraryStore(new RecordingLogger(), Db(), hints);

        await Assert.ThrowsAnyAsync<InvalidOperationException>(() => library.WriteAsync<bool>((_, _, _) =>
        {
            library.HintAfterCommit(NoteSyncAdapter.KindName);
            throw new InvalidOperationException("write failed");
        }));
        Assert.Empty(hints.Seen);

        await new LibraryFolderService(library).CreateAsync("F", null);
        Assert.Equal(new[] { AllFolders }, hints.Seen);
    }

    [Fact]
    public async Task A_failing_hint_receiver_never_fails_the_write()
    {
        await using var store = await NewNoteStoreAsync(new ThrowingHints());

        var put = await store.PutAsync(new Note { NoteId = "n1", Title = "T" });

        Assert.Equal(NoteCommitOutcome.Applied, put.Outcome);
        Assert.Equal(NoteCommitOutcome.Applied, (await store.CommitAsync("n1", null, put.Ver, "r1")).Outcome);
    }

    // ---- Flashcards --------------------------------------------------------------------------------

    [Fact]
    public async Task A_flashcard_write_hints_the_row_kinds_whole_and_one_that_changed_nothing_hints_nothing()
    {
        var hints = new RecordingHints();
        await using var store = new FlashcardStore(new RecordingLogger(), Db(), hints: hints);
        await store.InitializeAsync();

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            store.WriteAsync((_, _, _) =>
            {
                store.HintAfterCommit(FlashcardSyncKinds.ReviewDay);
                throw new InvalidOperationException("rolled back");
            }));
        Assert.Empty(hints.Seen);

        await store.WriteAsync((_, _, _) => Task.CompletedTask);
        Assert.Empty(hints.Seen);

        await store.WriteAsync(async (conn, tx, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "INSERT INTO FlashcardReviewUndone (Uid, CardId, ReviewedAt, UndoneAt) VALUES ('u1', 'c1', '2026-10-24T12:00:00Z', '2026-10-24T12:00:00Z');";
            await cmd.ExecuteNonQueryAsync(ct);
        });

        Assert.Equal(FlashcardSyncKinds.Rows.Select(k => (k, (string?)null)), hints.Seen);
    }

    [Fact]
    public async Task A_study_answer_and_its_undo_hint_the_one_review_day_the_scan_reads()
    {
        var hints = new RecordingHints();
        await using var h = new FlashcardSyncHarness(hints);
        await h.SeedAsync();
        var at = FlashcardSyncHarness.Now;
        var before = new FlashcardSchedule("card-1", at, null, null, 0, 0, FlashcardFsrsState.New, 0, null);
        var day = at.UtcDateTime.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        hints.Seen.Clear();

        var reviewId = await h.ReviewAsync("card-1", "deck-1", at);

        var id = Assert.Single(hints.Of(FlashcardSyncKinds.ReviewDay));
        Assert.Contains(id.Id!, (await h.ScanAsync(FlashcardSyncKinds.ReviewDay)).Keys);

        hints.Seen.Clear();
        Assert.True(await h.Study().UndoReviewAsync("deck-1", before, reviewId, day, wasNewIntroduction: true));

        Assert.Equal(new[] { id }, hints.Of(FlashcardSyncKinds.ReviewDay));
    }

    [Fact]
    public async Task Resetting_a_card_hints_the_day_its_event_is_filed_under()
    {
        var hints = new RecordingHints();
        await using var h = new FlashcardSyncHarness(hints);
        await h.SeedAsync();
        await h.ReviewAsync("card-1", "deck-1", FlashcardSyncHarness.Now);
        var fc = h.Fc;
        var reschedule = new FlashcardRescheduleService(fc.Store, fc.Cards, fc.Schedules, fc.Decks, fc.Presets, fc.Reviews,
            new FsrsScheduler(fc.Clock), fc.Clock);
        hints.Seen.Clear();

        await reschedule.ResetAsync(new[] { "card-1" }, keepCounts: false);

        var id = Assert.Single(hints.Of(FlashcardSyncKinds.ReviewDay));
        Assert.Equal(FlashcardReviewDayBody.EntityId("card-1", fc.Clock.Now), id.Id);
        Assert.Contains(id.Id!, (await h.ScanAsync(FlashcardSyncKinds.ReviewDay)).Keys);
    }

    [Fact]
    public async Task Imported_history_hints_the_review_days_whole_and_an_empty_import_hints_nothing()
    {
        var hints = new RecordingHints();
        await using var h = new FlashcardSyncHarness(hints);
        await h.SeedAsync();
        var history = new FlashcardReviewHistoryService(h.Fc.Store, h.Fc.Reviews);
        hints.Seen.Clear();

        await history.AddImportedAsync(Array.Empty<FlashcardReviewLog>());
        Assert.Empty(hints.Seen);

        await history.AddImportedAsync(new[]
        {
            new FlashcardReviewLog(FlashcardReviewLog.Unassigned, "card-1", "deck-1", "s1", FlashcardReviewGrade.Good,
                FlashcardSyncHarness.Now, 0, 3, 6, 5, FlashcardFsrsState.New, FlashcardFsrsState.Review),
        });

        Assert.Equal(new[] { (FlashcardSyncKinds.ReviewDay, (string?)null) }, hints.Of(FlashcardSyncKinds.ReviewDay));
    }

    [Fact]
    public async Task Trashing_and_restoring_a_card_hints_the_review_days()
    {
        var hints = new RecordingHints();
        await using var h = new FlashcardSyncHarness(hints);
        await h.SeedAsync();
        await h.ReviewAsync("card-1", "deck-1", FlashcardSyncHarness.Now);
        hints.Seen.Clear();

        await h.Fc.Trash.DeleteAsync(new[] { new TrashDeleteRequest(FlashcardCardTrashSource.TrashKind, "card-1") });

        Assert.Empty(await h.ScanAsync(FlashcardSyncKinds.ReviewDay));
        Assert.Contains((FlashcardSyncKinds.ReviewDay, (string?)null), hints.Seen);

        hints.Seen.Clear();
        var entry = Assert.Single(await h.Fc.HeldAsync());
        await h.Fc.Trash.RestoreAsync(new[] { entry.Id });

        Assert.Contains((FlashcardSyncKinds.ReviewDay, (string?)null), hints.Seen);
    }

    // ---- Mind maps ---------------------------------------------------------------------------------

    private static async Task SaveMapAsync(MindmapTestHarness h, string id)
    {
        var document = new MindmapDocument
        {
            Id = id,
            Title = id,
            Revision = 1,
            CreatedAt = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc),
            ModifiedAt = new DateTime(2026, 1, 2, 0, 0, 0, DateTimeKind.Utc),
            Elements = new[] { new MindmapElement { Id = "a", Kind = ElementKind.Text, Content = new FreeTextContent { Text = id } } },
            Edges = Array.Empty<MindmapEdge>(),
        };
        await h.Store.SaveAsync(document, MindmapDocumentService.FullSearchDelta(document));
    }

    [Fact]
    public async Task A_partial_mind_map_scan_reads_the_same_bodies_as_the_full_scan()
    {
        await using var h = new MindmapTestHarness();
        await SaveMapAsync(h, "m1");
        await SaveMapAsync(h, "m2");
        var adapter = new MindmapSyncAdapter(h.Store, null!);
        var full = (await adapter.ScanAsync(default)).ToDictionary(e => e.Id, e => e.Body);

        var partial = await adapter.ScanAsync(new HashSet<string> { "m2", "gone" }, default);

        var entity = Assert.Single(partial);
        Assert.Equal("m2", entity.Id);
        Assert.Equal(full["m2"], entity.Body);
    }

    [Fact]
    public async Task A_partial_mind_map_scan_leaves_out_a_trashed_map()
    {
        await using var h = new MindmapTestHarness();
        await SaveMapAsync(h, "m1");
        await h.Store.CaptureMapAsync("m1", "e1");

        Assert.Empty(await new MindmapSyncAdapter(h.Store, null!).ScanAsync(new HashSet<string> { "m1" }, default));
    }

    [Fact]
    public async Task Trashing_restoring_and_purging_a_mind_map_hint_its_id()
    {
        var hints = new RecordingHints();
        await using var h = new MindmapTestHarness(hints: hints);
        await SaveMapAsync(h, "m1");
        await SaveMapAsync(h, "m2");
        var m1 = (MindmapSyncAdapter.KindName, (string?)"m1");
        var m2 = (MindmapSyncAdapter.KindName, (string?)"m2");

        await h.Store.CaptureMapAsync("m1", "e1");
        Assert.Equal(new[] { m1 }, hints.Seen);

        hints.Seen.Clear();
        await h.Store.RestoreMapAsync("e1");
        Assert.Equal(new[] { m1 }, hints.Seen);

        await h.Store.CaptureMapAsync("m2", "e2");
        hints.Seen.Clear();
        await h.Store.PurgeMapAsync("e2");
        Assert.Equal(new[] { m2 }, hints.Seen);

        await h.Store.CaptureMapAsync("m1", "e3");
        hints.Seen.Clear();
        await h.Store.ReleaseMapsAsync(new[] { "e3" });
        Assert.Equal(new[] { m1 }, hints.Seen);
    }

    [Fact]
    public async Task Saving_a_mind_map_folder_hints_the_folders()
    {
        var hints = new RecordingHints();
        await using var h = new MindmapTestHarness(hints: hints);

        await h.Store.SaveFolderAsync(new MindmapFolder("f1", "F", null, 0));

        Assert.Equal(new[] { AllFolders }, hints.Seen);
    }

    [Fact]
    public void Only_synced_setting_keys_are_worth_a_hint()
    {
        Assert.True(SettingsSyncAdapter.IsSynced("Appearance.Theme"));
        Assert.False(SettingsSyncAdapter.IsSynced("AI.OpenRouterKey"));
    }
}
