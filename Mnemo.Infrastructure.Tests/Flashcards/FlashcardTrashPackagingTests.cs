using System;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Enums;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Trash;
using Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Mnemo.Infrastructure.Tests.Widgets;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

public sealed class FlashcardTrashPackagingTests
{
    private static async Task SeedHistoryAsync(FlashcardStoreHarness h)
    {
        await h.SeedDeckAsync();
        await AddCardAsync(h, "c1");
        await ScheduleAsync(h, "c1", reps: 4, stability: 10, dueInDays: 3);
        await h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await h.Reviews.AppendAsync(conn, tx, new FlashcardReviewLog(
                FlashcardReviewLog.Unassigned, "c1", "deck-1", "s", FlashcardReviewGrade.Good,
                h.Time.GetUtcNow(), 1, 4, 10, 5, FlashcardFsrsState.Review, FlashcardFsrsState.Review), ct);
        });
        var reschedule = new FlashcardRescheduleService(h.Store, h.Cards, h.Schedules, h.Decks, h.Presets, h.Reviews, new FsrsScheduler(h.Clock), h.Clock);
        await reschedule.SetDueAsync(["c1"], 2, matchInterval: true);
    }

    private static async Task<(string? Review, string? Event)> HistoryAsync(FlashcardStoreHarness h, string deck = "deck-1")
    {
        var reviews = await h.Store.ReadAsync((conn, ct) => h.Reviews.ListAllForDeckAsync(conn, deck, ct));
        var events = await FlashcardReviewEventTests.EventsAsync(h, deck);
        Assert.Equal("c1", Assert.Single(reviews).CardId);
        Assert.Equal("c1", Assert.Single(events).CardId);
        return (reviews[0].Uid, events[0].Uid);
    }

    private static async Task MoveAsync(FlashcardStoreHarness h)
    {
        await h.SeedDeckAsync("deck-2");
        var cards = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);
        await cards.MoveCardsAsync(["c1"], "deck-2");
    }

    [Fact]
    public async Task A_backup_with_both_decks_keeps_the_review_in_the_original_deck_only()
    {
        await using var source = new FlashcardStoreHarness();
        await SeedHistoryAsync(source);
        var history = await HistoryAsync(source);
        await MoveAsync(source);
        var exported = await Handler(source).ExportAsync(ExportContext());
        await using var target = new FlashcardStoreHarness();
        await target.Store.InitializeAsync();
        await Handler(target).ImportAsync(ImportContext(exported));
        Assert.Equal(history, await HistoryAsync(target));
        Assert.Empty(await target.Store.ReadAsync((conn, ct) => target.Reviews.ListAllForDeckAsync(conn, "deck-2", ct)));
        Assert.Empty(await FlashcardReviewEventTests.EventsAsync(target, "deck-2"));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Replacing_a_deck_keeps_history_of_cards_now_held_or_moved(bool held)
    {
        await using var h = new FlashcardStoreHarness();
        await SeedHistoryAsync(h);
        var history = await HistoryAsync(h);
        if (held)
            await new FlashcardCardTrashSource(h.Store).CaptureAsync("c1", "e1");
        else
            await MoveAsync(h);
        var context = FlashcardPackageFixture.ExportContext(MnemoPackageKinds.Export);
        context.Options.PayloadOptions[MnemoPayloadOptionKeys.DeckIds] = new[] { "deck-1" };
        var exported = await Handler(h).ExportAsync(context);
        Assert.Equal(1, exported.ItemCount);
        var result = await Handler(h).ImportAsync(FlashcardPackageFixture.ImportContext(exported, ImportConflictPolicy.Replace));
        Assert.Equal(1, result.ImportedCount);
        Assert.Equal(history, await HistoryAsync(h));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task A_backup_keeps_the_original_history_of_a_moved_card_when_its_old_deck_is_gone(bool purged)
    {
        await using var source = new FlashcardStoreHarness();
        await SeedHistoryAsync(source);
        var history = await HistoryAsync(source);
        await MoveAsync(source);
        var trash = new FlashcardDeckTrashSource(source.Store);
        await trash.CaptureAsync("deck-1", "e1");
        if (purged)
            Assert.True((await trash.PurgeAsync("e1")).Completed);
        var exported = await Handler(source).ExportAsync(ExportContext());
        await using var target = new FlashcardStoreHarness();
        await target.Store.InitializeAsync();
        await Handler(target).ImportAsync(ImportContext(exported));
        Assert.Equal("deck-2", Assert.Single(await ListDeckIdsAsync(target)));
        Assert.Equal("c1", Assert.Single(await ListLiveCardsAsync(target, "deck-2")).Id);
        Assert.Equal(history, await HistoryAsync(target, "deck-2"));
    }

    [Fact]
    public async Task A_deck_in_the_trash_is_not_in_a_package()
    {
        await using var h = new FlashcardStoreHarness();
        await h.SeedDeckAsync();
        await AddCardAsync(h, "c1");
        await new FlashcardDeckTrashSource(h.Store).CaptureAsync("deck-1", "e1");

        var exported = await Handler(h).ExportAsync(ExportContext());

        Assert.Equal(0, exported.ItemCount);
    }

    [Fact]
    public async Task A_card_in_the_trash_is_not_in_a_package_of_the_deck_it_sits_in()
    {
        await using var h = new FlashcardStoreHarness();
        await h.SeedDeckAsync();
        await AddCardAsync(h, "kept");
        await AddCardAsync(h, "deleted");
        await new FlashcardCardTrashSource(h.Store).CaptureAsync("deleted", "e1");

        var exported = await Handler(h).ExportAsync(ExportContext());

        Assert.Equal(1, exported.ItemCount);
        var imported = await ImportIntoFreshCollectionAsync(exported);
        Assert.Equal(1, imported.Cards);
    }

    [Theory]
    [InlineData(ImportConflictPolicy.KeepBoth)]
    [InlineData(ImportConflictPolicy.Skip)]
    [InlineData(ImportConflictPolicy.Replace)]
    public async Task Importing_a_deck_whose_id_the_trash_is_holding_lands_under_a_fresh_id(ImportConflictPolicy policy)
    {
        await using var source = new FlashcardStoreHarness();
        await source.SeedDeckAsync();
        await AddCardAsync(source, "c1");
        var exported = await Handler(source).ExportAsync(ExportContext());

        await using var target = new FlashcardStoreHarness();
        await target.SeedDeckAsync();
        await new FlashcardDeckTrashSource(target.Store).CaptureAsync("deck-1", "e1");

        var result = await Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(exported, policy));

        Assert.Equal(1, result.ImportedCount);
        Assert.Equal(0, result.SkippedCount);
        var copyDeckId = Assert.Single(await ListDeckIdsAsync(target));
        Assert.NotEqual("deck-1", copyDeckId);
        Assert.Equal("c1", Assert.Single(await ListLiveCardsAsync(target, copyDeckId)).Front);
        Assert.Empty(await ListLiveCardsAsync(target, "deck-1"));
    }

    [Theory]
    [InlineData(ImportConflictPolicy.KeepBoth)]
    [InlineData(ImportConflictPolicy.Replace)]
    public async Task Restoring_over_a_card_the_trash_is_holding_leaves_the_held_card_as_it_was(ImportConflictPolicy policy)
    {
        await using var h = new FlashcardStoreHarness();
        await h.SeedDeckAsync();
        await AddCardAsync(h, "kept");
        await AddCardAsync(h, "held");
        await ScheduleAsync(h, "held", reps: 4, stability: 10, dueInDays: 3);
        var exported = await Handler(h).ExportAsync(ExportContext());

        await ScheduleAsync(h, "held", reps: 9, stability: 40, dueInDays: 30);
        await new FlashcardCardTrashSource(h.Store).CaptureAsync("held", "e1");

        var result = await Handler(h).ImportAsync(FlashcardPackageFixture.ImportContext(exported, policy));

        var schedule = await ReadScheduleAsync(h, "held");
        Assert.Equal(9, schedule.Reps);
        Assert.Equal(40, schedule.Stability);
        Assert.True(await IsHeldAsync(h, "held"));

        if (policy == ImportConflictPolicy.KeepBoth)
        {
            Assert.Equal(1, result.DuplicatedCount);
            var copyDeckId = Assert.Single((await ListDeckIdsAsync(h)).Where(id => id != "deck-1"));
            var copies = await ListLiveCardsAsync(h, copyDeckId);
            Assert.Equal(new[] { "held", "kept" }, copies.Select(c => c.Front).OrderBy(f => f, StringComparer.Ordinal).ToArray());
            var copyOfHeld = copies.Single(c => c.Front == "held");
            Assert.NotEqual("held", copyOfHeld.Id);
            Assert.Equal(4, (await ReadScheduleAsync(h, copyOfHeld.Id)).Reps);
        }
        else
        {
            Assert.Equal(0, result.SkippedCount);
            var live = await ListLiveCardsAsync(h, "deck-1");
            Assert.Equal(new[] { "held", "kept" }, live.Select(c => c.Front).OrderBy(f => f, StringComparer.Ordinal).ToArray());
            var copyOfHeld = live.Single(c => c.Front == "held");
            Assert.NotEqual("held", copyOfHeld.Id);
            Assert.Equal(4, (await ReadScheduleAsync(h, copyOfHeld.Id)).Reps);
        }
    }

    [Fact]
    public async Task Restoring_a_copy_over_material_the_trash_is_holding_gives_the_copy_material_of_its_own()
    {
        await using var h = new FlashcardStoreHarness();
        await h.SeedDeckAsync();
        var cards = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);
        var card = await cards.CreateCardAsync(new FlashcardCardDraft(
            "deck-1", FlashcardType.Classic, "front", "back", Array.Empty<string>(), Array.Empty<FlashcardAttachment>()));
        Assert.NotNull(card.FactId);
        var exported = await Handler(h).ExportAsync(ExportContext());

        await new FlashcardFactTrashSource(h.Store).CaptureAsync(card.FactId!, "e1");

        var result = await Handler(h).ImportAsync(FlashcardPackageFixture.ImportContext(exported, ImportConflictPolicy.KeepBoth));

        Assert.Equal(1, result.DuplicatedCount);
        var copyDeckId = Assert.Single((await ListDeckIdsAsync(h)).Where(id => id != "deck-1"));
        var copy = Assert.Single(await ListLiveCardsAsync(h, copyDeckId));
        Assert.NotEqual(card.Id, copy.Id);
        Assert.NotEqual(card.FactId, copy.FactId);
        var material = await h.FactService.GetFactForCardAsync(copy.Id);
        Assert.NotNull(material);
        Assert.Equal("front", material.Value(FlashcardCardType.BasicFrontFieldId));
        Assert.True(await IsHeldAsync(h, card.Id));
    }

    private static FlashcardsMnemoPayloadHandler Handler(FlashcardStoreHarness h) =>
        FlashcardPackageFixture.Handler(h);

    private static MnemoPayloadExportContext ExportContext() => FlashcardPackageFixture.ExportContext();

    private static MnemoPayloadImportContext ImportContext(MnemoPayloadExportData exported) =>
        FlashcardPackageFixture.ImportContext(exported);

    private static async Task<(int Decks, int Cards)> ImportIntoFreshCollectionAsync(MnemoPayloadExportData exported)
    {
        await using var target = new FlashcardStoreHarness();
        await target.Store.InitializeAsync();
        var result = await Handler(target).ImportAsync(ImportContext(exported));
        return (result.ImportedCount, await CountCardsAsync(target));
    }

    private static Task AddCardAsync(FlashcardStoreHarness h, string cardId)
    {
        var card = FlashcardStoreHarness.Card(cardId, "deck-1", cardId, "back");
        return h.AddCardAsync(card, Core.Models.Flashcards.FlashcardSchedule.NewFor(cardId, h.Time.GetUtcNow()));
    }

    private static Task<int> CountCardsAsync(FlashcardStoreHarness h) =>
        h.Store.ReadAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT COUNT(*) FROM FlashcardCards;";
            return System.Convert.ToInt32(await cmd.ExecuteScalarAsync(ct) ?? 0);
        });

    private static Task ScheduleAsync(FlashcardStoreHarness h, string cardId, int reps, double stability, int dueInDays) =>
        h.Store.WriteAsync((conn, tx, ct) => h.Schedules.UpsertAsync(conn, tx, new FlashcardSchedule(
            cardId, h.Time.GetUtcNow().AddDays(dueInDays), stability, 5, reps, 0, FlashcardFsrsState.Review, 0, h.Time.GetUtcNow()), ct));

    private static async Task<FlashcardSchedule> ReadScheduleAsync(FlashcardStoreHarness h, string cardId)
    {
        var schedule = await h.Store.ReadAsync((conn, ct) => h.Schedules.GetAsync(conn, cardId, ct));
        Assert.NotNull(schedule);
        return schedule;
    }

    private static Task<System.Collections.Generic.IReadOnlyList<Flashcard>> ListLiveCardsAsync(FlashcardStoreHarness h, string deckId) =>
        h.Store.ReadAsync((conn, ct) => h.Cards.ListByDeckAsync(conn, deckId, ct));

    private static async Task<string[]> ListDeckIdsAsync(FlashcardStoreHarness h)
    {
        var headers = await h.Store.ReadAsync((conn, ct) => h.Decks.ListHeadersAsync(conn, ct));
        return [.. headers.Select(d => d.Id)];
    }

    private static Task<bool> IsHeldAsync(FlashcardStoreHarness h, string cardId) =>
        h.Store.ReadAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT COUNT(*) FROM FlashcardCards WHERE Id = $id AND TrashId IS NOT NULL;";
            cmd.Parameters.AddWithValue("$id", cardId);
            return System.Convert.ToInt32(await cmd.ExecuteScalarAsync(ct) ?? 0) == 1;
        });
}
