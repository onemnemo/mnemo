using System;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>The first card of each deck, read for every deck in one query.</summary>
public sealed class FlashcardDeckCoverTests
{
    private static readonly DateTimeOffset Now = new(2026, 3, 5, 9, 30, 0, TimeSpan.Zero);

    [Fact]
    public async Task A_deck_with_no_cards_has_no_cover()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync();

        var covers = await Covers(h);

        Assert.Empty(covers);
    }

    [Fact]
    public async Task Each_deck_gets_its_oldest_live_card()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync("deck-1");
        await h.SeedDeckAsync("deck-2");
        await AddAsync(h, "a-new", "deck-1", "Newer", Now.AddHours(1));
        await AddAsync(h, "a-old", "deck-1", "Older", Now);
        await AddAsync(h, "b-only", "deck-2", "Only", Now.AddDays(1));

        var covers = (await Covers(h)).ToDictionary(c => c.DeckId);

        Assert.Equal(2, covers.Count);
        Assert.Equal("Older", covers["deck-1"].Front);
        Assert.Equal("Only", covers["deck-2"].Front);
        Assert.Equal(FlashcardType.Classic, covers["deck-1"].Type);
    }

    [Fact]
    public async Task A_card_the_trash_holds_is_not_a_cover()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync();
        await AddAsync(h, "kept", "deck-1", "Kept", Now.AddHours(1));
        await AddAsync(h, "gone", "deck-1", "Gone", Now);
        await h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "UPDATE FlashcardCards SET TrashId = 'held' WHERE Id = 'gone';";
            await cmd.ExecuteNonQueryAsync(ct);
        });

        var cover = Assert.Single(await Covers(h));

        Assert.Equal("Kept", cover.Front);
    }

    [Fact]
    public async Task An_occlusion_card_is_a_cover_by_its_text_front()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync();
        await h.AddCardAsync(
            FlashcardStoreHarness.Card("occ", "deck-1", "Label the cell", "A", type: FlashcardType.Occlusion),
            new FlashcardSchedule("occ", Now, null, null, 0, 0, FlashcardFsrsState.New, 0, null));

        var cover = Assert.Single(await Covers(h));

        Assert.Equal(FlashcardType.Occlusion, cover.Type);
        Assert.Equal("Label the cell", cover.Front);
    }

    [Fact]
    public async Task A_deck_in_the_trash_has_no_cover()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync();
        await AddAsync(h, "a", "deck-1", "Front", Now);
        await h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "UPDATE FlashcardDecks SET TrashId = 'held' WHERE Id = 'deck-1';";
            await cmd.ExecuteNonQueryAsync(ct);
        });

        Assert.Empty(await Covers(h));
    }

    private static async Task<System.Collections.Generic.IReadOnlyList<FlashcardDeckCover>> Covers(FlashcardStoreHarness h) =>
        await h.Store.ReadAsync((conn, ct) => h.Cards.ListDeckCoversAsync(conn, ct));

    private static Task AddAsync(FlashcardStoreHarness h, string id, string deckId, string front, DateTimeOffset created) =>
        h.AddCardAsync(
            FlashcardStoreHarness.Card(id, deckId, front, "A") with { CreatedAt = created },
            new FlashcardSchedule(id, created, null, null, 0, 0, FlashcardFsrsState.New, 0, null));
}
