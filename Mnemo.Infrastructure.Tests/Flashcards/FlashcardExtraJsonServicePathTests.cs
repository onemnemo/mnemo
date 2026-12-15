using System;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Models.Trash;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Trash;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>
/// An unknown field stored on a row survives the service paths that rewrite it.
/// </summary>
public sealed class FlashcardExtraJsonServicePathTests
{
    private const string Extra = """{"futureField":[1,2]}""";

    private static readonly DateTimeOffset Now = new(2026, 3, 5, 9, 30, 0, TimeSpan.Zero);

    [Fact]
    public async Task A_deck_keeps_unknown_fields_on_its_rows_through_the_trash_and_back()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));
        await PlantAsync(h, "FlashcardDecks", "Id", deckId);
        await PlantAsync(h, "FlashcardCards", "Id", "c1");
        await PlantAsync(h, "FlashcardScheduling", "CardId", "c1");

        await h.Trash.DeleteAsync([new TrashDeleteRequest(FlashcardDeckTrashSource.TrashKind, deckId)]);
        var entry = Assert.Single(await h.HeldAsync());
        var restored = Assert.Single(await h.Trash.RestoreAsync([entry.Id]));

        Assert.Equal(TrashRestoreOutcome.Restored, restored.Outcome);
        Assert.Equal(Extra, await ReadAsync(h, "FlashcardDecks", "Id", deckId));
        Assert.Equal(Extra, await ReadAsync(h, "FlashcardCards", "Id", "c1"));
        Assert.Equal(Extra, await ReadAsync(h, "FlashcardScheduling", "CardId", "c1"));
    }

    [Fact]
    public async Task Answering_a_card_keeps_the_unknown_field_on_its_schedule()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));
        await PlantAsync(h, "FlashcardScheduling", "CardId", "c1");
        var study = new FlashcardStudyService(
            h.Store, h.Decks, h.Schedules, h.Presets, h.Reviews, h.DailyStats, h.Cards, h.Facts, new FsrsScheduler(h.Clock), h.Clock);
        var session = await study.StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));

        await session.GradeAsync(FlashcardReviewGrade.Good);

        var schedule = await h.Store.ReadAsync((conn, ct) => h.Schedules.GetAsync(conn, "c1", ct));
        Assert.True(schedule!.Reps > 0);
        Assert.Equal(Extra, await ReadAsync(h, "FlashcardScheduling", "CardId", "c1"));
    }

    [Fact]
    public async Task Moving_a_card_keeps_its_unknown_field()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        var other = await h.SeedDeckAsync("deck-2");
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));
        await PlantAsync(h, "FlashcardCards", "Id", "c1");

        await h.Store.WriteAsync((conn, tx, ct) => h.Cards.MoveManyAsync(conn, tx, ["c1"], other, Now, ct));

        var card = await h.Store.ReadAsync((conn, ct) => h.Cards.GetAsync(conn, "c1", ct));
        Assert.Equal(other, card!.DeckId);
        Assert.Equal(Extra, await ReadAsync(h, "FlashcardCards", "Id", "c1"));
    }

    private static Task PlantAsync(FlashcardStoreHarness h, string table, string idColumn, string id) =>
        h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = $"UPDATE {table} SET ExtraJson = $extra WHERE {idColumn} = $id;";
            cmd.Parameters.AddWithValue("$extra", Extra);
            cmd.Parameters.AddWithValue("$id", id);
            Assert.Equal(1, await cmd.ExecuteNonQueryAsync(ct));
        });

    private static Task<string?> ReadAsync(FlashcardStoreHarness h, string table, string idColumn, string id) =>
        h.Store.ReadAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = $"SELECT ExtraJson FROM {table} WHERE {idColumn} = $id;";
            cmd.Parameters.AddWithValue("$id", id);
            var value = await cmd.ExecuteScalarAsync(ct);
            return value is null or DBNull ? null : (string)value;
        });
}
