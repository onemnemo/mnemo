using System.Globalization;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Sync.Tests;
using Mnemo.Sync;
using Mnemo.Infrastructure.Services.Sync.Adapters;
using Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;
using Mnemo.Infrastructure.Tests.ImportExport;
using Mnemo.Infrastructure.Tests.Notes;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class SyncPartialScanAdapterTests
{
    private sealed class NoCache : ISettingsCacheInvalidator
    {
        public void Invalidate(string key)
        {
        }
    }

    /// <summary>The partial read of <paramref name="ids"/> must equal the full scan restricted to them.</summary>
    private static async Task AssertMatchesFullAsync(ISyncEntityAdapter adapter, params string[] ids)
    {
        var full = (await adapter.ScanAsync(default)).Where(e => ids.Contains(e.Id)).ToList();
        var partial = await ((ISyncPartialScanAdapter)adapter).ScanAsync(ids.ToHashSet(StringComparer.Ordinal), default);

        Assert.Equal(full.Select(e => (e.Id, e.Body)), partial.Select(e => (e.Id, e.Body)));
    }

    [Fact]
    public async Task Flashcard_partial_reads_match_the_full_scan_and_leave_out_missing_and_trashed_rows()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        await h.SeedCardAsync("card-2", "deck-1", null, null);
        await h.Fc.SeedDeckAsync("deck-2");
        await h.SeedCardAsync("card-3", "deck-2", null, null);
        await h.ReviewAsync("card-1", "deck-1", FlashcardSyncHarness.Now);
        await h.ReviewAsync("card-2", "deck-1", FlashcardSyncHarness.Now);
        var card2 = (await h.BodyAsync(FlashcardSyncKinds.Card, "card-2"))!;
        var card3 = (await h.BodyAsync(FlashcardSyncKinds.Card, "card-3"))!;
        await h.Fc.Trash.DeleteAsync(new[] { new TrashDeleteRequest("card", "card-2") });
        await h.Fc.Trash.DeleteAsync(new[] { new TrashDeleteRequest("deck", "deck-2") });

        await AssertMatchesFullAsync(h[FlashcardSyncKinds.Preset], "preset-standard", "missing");
        await AssertMatchesFullAsync(h[FlashcardSyncKinds.CardType], "basic", "cloze", "missing");
        await AssertMatchesFullAsync(h[FlashcardSyncKinds.Deck], "deck-1", "deck-2", "missing");
        await AssertMatchesFullAsync(h[FlashcardSyncKinds.Fact], "fact-1", "missing");
        await AssertMatchesFullAsync(h[FlashcardSyncKinds.Card], "card-1", "card-2", "card-3", "missing");
        await AssertMatchesFullAsync(h[FlashcardSyncKinds.Schedule], "card-1", "card-2", "missing");
        await AssertMatchesFullAsync(h[FlashcardSyncKinds.ReviewDay], "card-1/2026-10-24", "card-2/2026-10-24", "card-1/2026-10-25");

        var cards = (ISyncPartialScanAdapter)h[FlashcardSyncKinds.Card];
        var read = await cards.ScanAsync(new HashSet<string> { "card-1", "card-2", "card-3" }, default);
        Assert.Equal(new[] { "card-1" }, read.Select(e => e.Id));
        Assert.True(cards.CountsAsDirectDelete("card-2", card2));
        Assert.False(cards.CountsAsDirectDelete("card-3", card3));
    }

    [Fact]
    public async Task A_new_answer_is_read_from_that_card_alone()
    {
        const int cards = 200;
        const int perCard = 10;
        await using var h = new FlashcardSyncHarness();
        await h.Fc.SeedDeckAsync();
        await h.Fc.Store.WriteAsync(async (conn, tx, ct) =>
        {
            for (var c = 0; c < cards; c++)
            {
                var id = "card-" + c.ToString("D3", CultureInfo.InvariantCulture);
                await using var cmd = conn.CreateCommand();
                cmd.Transaction = tx;
                cmd.CommandText = """
                    INSERT INTO FlashcardCards (Id, DeckId, Type, Front, Back, TagsJson, State, IsFlagged, AttachmentsJson, CreatedAt, UpdatedAt)
                    VALUES ($id, 'deck-1', 0, 'Q', 'A', '[]', 0, 0, '[]', $at, $at);
                    INSERT INTO FlashcardScheduling (CardId, DueDate, Reps, Lapses, FsrsState, LearningStepIndex) VALUES ($id, $at, 0, 0, 0, 0);
                    """;
                cmd.Parameters.AddWithValue("$id", id);
                cmd.Parameters.AddWithValue("$at", FlashcardSyncHarness.Ts(FlashcardSyncHarness.Now));
                await cmd.ExecuteNonQueryAsync(ct);
                for (var r = 0; r < perCard; r++)
                {
                    await using var review = conn.CreateCommand();
                    review.Transaction = tx;
                    review.CommandText = """
                        INSERT INTO FlashcardReviews (CardId, DeckId, SessionId, Grade, ReviewedAt, ElapsedDays, ScheduledDays, StateAfter, Uid)
                        VALUES ($id, 'deck-1', 's', 3, $at, 1, 1, 2, $uid);
                        """;
                    review.Parameters.AddWithValue("$id", id);
                    review.Parameters.AddWithValue("$at", FlashcardSyncHarness.Ts(FlashcardSyncHarness.Now.AddDays(-r - 1)));
                    review.Parameters.AddWithValue("$uid", $"{id}-{r}");
                    await review.ExecuteNonQueryAsync(ct);
                }
            }
        });
        var adapter = (FlashcardReviewDaySyncAdapter)h[FlashcardSyncKinds.ReviewDay];
        await h.ReviewAsync("card-007", "deck-1", FlashcardSyncHarness.Now);
        const string day = "card-007/2026-10-24";

        var before = adapter.RowsRead;
        var partial = await adapter.ScanAsync(new HashSet<string> { day }, default);
        var partialRows = adapter.RowsRead - before;

        before = adapter.RowsRead;
        var full = await adapter.ScanAsync(default);
        Assert.Equal(cards * perCard + 1, adapter.RowsRead - before);
        Assert.Equal(perCard + 1, partialRows);
        Assert.Equal(full.Single(e => e.Id == day).Body, Assert.Single(partial).Body);
    }

    [Fact]
    public async Task Note_partial_reads_match_the_full_scan()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        foreach (var id in new[] { "n1", "n2", "n3" })
        {
            await h.Notes.SaveNoteAsync(new Note
            {
                NoteId = id,
                Title = "Note " + id,
                CreatedAt = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc),
                Blocks = [new Block { Id = id + "-b", Type = BlockType.Text, Spans = { InlineSpan.Plain("text") } }],
            });
        }
        await h.Notes.DeleteNoteAsync("n3");
        var adapter = new NoteSyncAdapter(h.Notes, h.Folders, null!, h.Storage, h.Store, h.Store);

        await AssertMatchesFullAsync(adapter, "n1", "n3", "missing");
        Assert.Equal(new[] { "n1" }, (await adapter.ScanAsync(new HashSet<string> { "n1", "n3", "missing" }, default)).Select(e => e.Id));
    }

    [Fact]
    public async Task A_note_the_index_has_lost_is_absent_from_both_scans()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        foreach (var id in new[] { "n1", "n2" })
        {
            await h.Notes.SaveNoteAsync(new Note
            {
                NoteId = id,
                Title = "Note " + id,
                CreatedAt = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc),
                Blocks = [new Block { Id = id + "-b", Type = BlockType.Text, Spans = { InlineSpan.Plain("text") } }],
            });
        }
        await h.Storage.SaveAsync("notes_index", new List<string> { "n1" });
        var adapter = new NoteSyncAdapter(h.Notes, h.Folders, null!, h.Storage, h.Store, h.Store);

        await AssertMatchesFullAsync(adapter, "n1", "n2");
        Assert.Equal(new[] { "n1" }, (await adapter.ScanAsync(new HashSet<string> { "n1", "n2" }, default)).Select(e => e.Id));
        Assert.Equal(new[] { "n1" }, (await adapter.ScanAsync(default)).Select(e => e.Id));
    }

    [Fact]
    public async Task A_card_removed_outright_under_a_trashed_deck_is_not_counted_as_a_direct_delete()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        await h.Fc.SeedDeckAsync("deck-2");
        await h.SeedCardAsync("card-3", "deck-2", null, null);
        var card3 = (await h.BodyAsync(FlashcardSyncKinds.Card, "card-3"))!;
        await h.Fc.Trash.DeleteAsync(new[] { new TrashDeleteRequest("deck", "deck-2") });
        await h.ExecAsync("DELETE FROM FlashcardScheduling WHERE CardId = 'card-3'; DELETE FROM FlashcardCards WHERE Id = 'card-3';");
        var cards = (ISyncPartialScanAdapter)h[FlashcardSyncKinds.Card];

        var read = await cards.ScanAsync(new HashSet<string> { "card-3" }, new Dictionary<string, string> { ["card-3"] = card3 }, default);

        Assert.Empty(read);
        Assert.False(cards.CountsAsDirectDelete("card-3", card3));
    }

    [Fact]
    public async Task Settings_partial_reads_match_the_full_scan()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        await h.Storage.SaveAsync("App.Language", "nb");
        await h.Storage.SaveAsync("Appearance.Theme", "dark");
        await h.Storage.SaveAsync("AI.Key", "secret");
        var adapter = new SettingsSyncAdapter(h.Storage, new NoCache());

        await AssertMatchesFullAsync(adapter, "App.Language", "Editor.Width", "AI.Key");
        Assert.Equal(new[] { "App.Language" }, (await adapter.ScanAsync(new HashSet<string> { "App.Language", "AI.Key" }, default)).Select(e => e.Id));
    }

    /// <summary>Creates cards from card-0000 on, each with one review on the harness day.</summary>
    private static async Task<List<string>> SeedCardsAsync(FlashcardSyncHarness h, int count)
    {
        await h.Fc.SeedDeckAsync();
        var ids = new List<string>();
        await h.Fc.Store.WriteAsync(async (conn, tx, ct) =>
        {
            for (var c = 0; c < count; c++)
            {
                var id = "card-" + c.ToString("D4", CultureInfo.InvariantCulture);
                ids.Add(id);
                await using var cmd = conn.CreateCommand();
                cmd.Transaction = tx;
                cmd.CommandText = """
                    INSERT INTO FlashcardCards (Id, DeckId, Type, Front, Back, TagsJson, State, IsFlagged, AttachmentsJson, CreatedAt, UpdatedAt)
                    VALUES ($id, 'deck-1', 0, 'Q', 'A', '[]', 0, 0, '[]', $at, $at);
                    INSERT INTO FlashcardScheduling (CardId, DueDate, Reps, Lapses, FsrsState, LearningStepIndex) VALUES ($id, $at, 0, 0, 0, 0);
                    INSERT INTO FlashcardReviews (CardId, DeckId, SessionId, Grade, ReviewedAt, ElapsedDays, ScheduledDays, StateAfter, Uid)
                    VALUES ($id, 'deck-1', 's', 3, $at, 1, 1, 2, $id);
                    """;
                cmd.Parameters.AddWithValue("$id", id);
                cmd.Parameters.AddWithValue("$at", FlashcardSyncHarness.Ts(FlashcardSyncHarness.Now));
                await cmd.ExecuteNonQueryAsync(ct);
            }
        });
        return ids;
    }

    [Theory]
    [InlineData(500)]
    [InlineData(501)]
    [InlineData(1200)]
    public async Task Partial_reads_of_many_ids_cross_the_chunk_boundary_intact(int size)
    {
        await using var h = new FlashcardSyncHarness();
        var ids = await SeedCardsAsync(h, 1200);
        var wanted = ids.Take(size).ToArray();
        var days = wanted.Select(id => id + "/2026-10-24").ToArray();

        await AssertMatchesFullAsync(h[FlashcardSyncKinds.Card], wanted);
        await AssertMatchesFullAsync(h[FlashcardSyncKinds.Schedule], wanted);
        await AssertMatchesFullAsync(h[FlashcardSyncKinds.ReviewDay], days);
        Assert.Equal(size, (await ((ISyncPartialScanAdapter)h[FlashcardSyncKinds.Card]).ScanAsync(wanted.ToHashSet(), default)).Count);
        Assert.Equal(size, (await ((ISyncPartialScanAdapter)h[FlashcardSyncKinds.ReviewDay]).ScanAsync(days.ToHashSet(), default)).Count);
    }

    [Fact]
    public async Task An_empty_id_set_reads_nothing()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        foreach (var adapter in h.Adapters.Values.Cast<ISyncPartialScanAdapter>())
            Assert.Empty(await adapter.ScanAsync(new HashSet<string>(), default));
    }

    [Fact]
    public async Task A_malformed_review_day_id_is_not_returned()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        await h.ReviewAsync("card-1", "deck-1", FlashcardSyncHarness.Now);
        var adapter = (ISyncPartialScanAdapter)h[FlashcardSyncKinds.ReviewDay];

        var read = await adapter.ScanAsync(new HashSet<string> { "card-1", "card-1/not-a-day", "/2026-10-24", "card-1/2026-10-24" }, default);

        Assert.Equal(new[] { "card-1/2026-10-24" }, read.Select(e => e.Id));
    }

    [Fact]
    public async Task A_card_under_a_trashed_fact_and_its_schedule_are_absent()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        await h.Fc.Trash.DeleteAsync(new[] { new TrashDeleteRequest("fact", "fact-1") });

        Assert.Empty(await ((ISyncPartialScanAdapter)h[FlashcardSyncKinds.Card]).ScanAsync(new HashSet<string> { "card-1" }, default));
        Assert.Empty(await ((ISyncPartialScanAdapter)h[FlashcardSyncKinds.Schedule]).ScanAsync(new HashSet<string> { "card-1" }, default));
        Assert.Empty(await ((ISyncPartialScanAdapter)h[FlashcardSyncKinds.Fact]).ScanAsync(new HashSet<string> { "fact-1" }, default));
    }

    [Fact]
    public async Task A_note_in_the_trash_is_absent_from_a_partial_read()
    {
        await using var h = await NotesMarkdownImportHarness.CreateAsync();
        var kept = await h.SeedNoteAsync("Kept");
        var trashed = await h.SeedNoteAsync("Trashed");
        await h.Trash.DeleteAsync(new[] { new TrashDeleteRequest("note", trashed.NoteId) });
        var adapter = new NoteSyncAdapter(h.Notes, h.Folders, h.Trash, h.Storage, h.Store, h.Store);

        await AssertMatchesFullAsync(adapter, kept.NoteId, trashed.NoteId);
        Assert.Equal(new[] { kept.NoteId }, (await adapter.ScanAsync(new HashSet<string> { kept.NoteId, trashed.NoteId }, default)).Select(e => e.Id));
    }
}
