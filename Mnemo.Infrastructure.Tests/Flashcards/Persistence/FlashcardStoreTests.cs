using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards.Persistence;

public sealed class FlashcardStoreTests
{
    [Fact]
    public async Task CardAndSchedule_RoundTrip()
    {
        await using var h = new FlashcardStoreHarness();
        var deckId = await h.SeedDeckAsync();
        var card = FlashcardStoreHarness.Card("c1", deckId, "Front one", "Back one");
        var schedule = FlashcardSchedule.NewFor("c1", DateTimeOffset.UtcNow);

        await h.AddCardAsync(card, schedule);

        var loaded = await h.Store.ReadAsync((conn, ct) => h.Cards.GetAsync(conn, "c1", ct));
        var sched = await h.Store.ReadAsync((conn, ct) => h.Schedules.GetAsync(conn, "c1", ct));

        Assert.NotNull(loaded);
        Assert.Equal("Front one", loaded!.Front);
        Assert.Equal(FlashcardCardState.Active, loaded.State);
        Assert.NotNull(sched);
        Assert.Equal(FlashcardFsrsState.New, sched!.FsrsState);
    }

    [Fact]
    public async Task WriteAsync_RollsBackEntireTransaction_OnFailure()
    {
        await using var h = new FlashcardStoreHarness();
        var deckId = await h.SeedDeckAsync();

        await Assert.ThrowsAsync<InvalidOperationException>(() => h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await h.Cards.InsertAsync(conn, tx, FlashcardStoreHarness.Card("c1", deckId, "F", "B"), ct);
            throw new InvalidOperationException("boom after first write");
        }));

        var count = await h.Store.ReadAsync(async (conn, ct) =>
        {
            var page = await h.Cards.GetPageAsync(conn, new FlashcardCardQuery(deckId), DateTimeOffset.UtcNow, ct);
            return page.TotalCount;
        });
        Assert.Equal(0, count);
    }

    [Fact]
    public async Task ConcurrentWrites_AllLand_WithoutSqliteBusy()
    {
        await using var h = new FlashcardStoreHarness();
        var deckId = await h.SeedDeckAsync();
        var now = DateTimeOffset.UtcNow;

        var writes = Enumerable.Range(0, 40).Select(i => h.AddCardAsync(
            FlashcardStoreHarness.Card($"c{i}", deckId, $"Front {i}", $"Back {i}"),
            FlashcardSchedule.NewFor($"c{i}", now)));
        var reads = Enumerable.Range(0, 20).Select(_ =>
            h.Store.ReadAsync((conn, ct) => h.Cards.GetCountsAsync(conn, deckId, ct)));

        await Task.WhenAll(writes.Concat<Task>(reads));

        var counts = await h.Store.ReadAsync((conn, ct) => h.Cards.GetCountsAsync(conn, deckId, ct));
        Assert.Equal(40, counts.Total);
    }

    [Fact]
    public async Task GetRawDueCounts_BucketsByStateAndDueDate()
    {
        await using var h = new FlashcardStoreHarness();
        var deckId = await h.SeedDeckAsync();
        var now = DateTimeOffset.UtcNow;

        await h.AddCardAsync(FlashcardStoreHarness.Card("new", deckId, "n", "n"),
            FlashcardSchedule.NewFor("new", now));
        await h.AddCardAsync(FlashcardStoreHarness.Card("due", deckId, "d", "d"),
            new FlashcardSchedule("due", now.AddDays(-1), 5, 5, 3, 0, FlashcardFsrsState.Review, 0, now.AddDays(-4)));
        await h.AddCardAsync(FlashcardStoreHarness.Card("learn", deckId, "l", "l"),
            new FlashcardSchedule("learn", now.AddMinutes(-1), null, null, 1, 0, FlashcardFsrsState.Learning, 0, now));
        await h.AddCardAsync(FlashcardStoreHarness.Card("future", deckId, "f", "f"),
            new FlashcardSchedule("future", now.AddDays(3), 20, 5, 4, 0, FlashcardFsrsState.Review, 0, now));
        await h.AddCardAsync(FlashcardStoreHarness.Card("susp", deckId, "s", "s", FlashcardCardState.Suspended),
            FlashcardSchedule.NewFor("susp", now));

        var counts = await h.Store.ReadAsync((conn, ct) => h.Schedules.GetRawDueCountsAsync(conn, deckId, now, ct));

        Assert.Equal(1, counts.New);
        Assert.Equal(1, counts.Learning);
        Assert.Equal(1, counts.Due);
    }

    [Fact]
    public async Task Search_RanksByRelevance_AndExcludesSuspendedByDefault()
    {
        await using var h = new FlashcardStoreHarness();
        var deckId = await h.SeedDeckAsync();
        var now = DateTimeOffset.UtcNow;

        await h.AddCardAsync(FlashcardStoreHarness.Card("a", deckId, "plate tectonics boundary", "divergent"),
            FlashcardSchedule.NewFor("a", now));
        await h.AddCardAsync(FlashcardStoreHarness.Card("b", deckId, "ocean crust", "recycled at subduction plate zones"),
            FlashcardSchedule.NewFor("b", now));
        await h.AddCardAsync(FlashcardStoreHarness.Card("s", deckId, "plate suspended card", "hidden",
                FlashcardCardState.Suspended),
            FlashcardSchedule.NewFor("s", now));

        var active = await h.Store.ReadAsync((conn, ct) =>
            h.Cards.SearchAsync(conn, "plate", FlashcardSearchScope.ActiveOnly, 20, ct));
        Assert.DoesNotContain(active, c => c.Id == "s");
        Assert.Equal(2, active.Count);

        var withSuspended = await h.Store.ReadAsync((conn, ct) =>
            h.Cards.SearchAsync(conn, "plate", FlashcardSearchScope.IncludeSuspended, 20, ct));
        Assert.Contains(withSuspended, c => c.Id == "s");
    }

    [Fact]
    public async Task PagedQuery_FiltersByState_AndReportsTotal()
    {
        await using var h = new FlashcardStoreHarness();
        var deckId = await h.SeedDeckAsync();
        var now = DateTimeOffset.UtcNow;

        for (var i = 0; i < 5; i++)
            await h.AddCardAsync(FlashcardStoreHarness.Card($"n{i}", deckId, $"new {i}", "x"),
                FlashcardSchedule.NewFor($"n{i}", now));
        await h.AddCardAsync(FlashcardStoreHarness.Card("susp", deckId, "suspended", "x", FlashcardCardState.Suspended),
            FlashcardSchedule.NewFor("susp", now));

        var newPage = await h.Store.ReadAsync((conn, ct) => h.Cards.GetPageAsync(
            conn, new FlashcardCardQuery(deckId, State: FlashcardCardStateFilter.New, Limit: 3), now, ct));
        Assert.Equal(5, newPage.TotalCount);
        Assert.Equal(3, newPage.Items.Count);

        var suspPage = await h.Store.ReadAsync((conn, ct) => h.Cards.GetPageAsync(
            conn, new FlashcardCardQuery(deckId, State: FlashcardCardStateFilter.Suspended), now, ct));
        Assert.Equal(1, suspPage.TotalCount);
    }

    [Fact]
    public async Task PagedQuery_DueSort_PutsNewCardsAfterDueOnesAndBeforeLaterOnes()
    {
        await using var h = new FlashcardStoreHarness();
        var deckId = await h.SeedDeckAsync();
        var now = DateTimeOffset.UtcNow;

        await h.AddCardAsync(FlashcardStoreHarness.Card("later", deckId, "later", "x"),
            FlashcardSchedule.NewFor("later", now) with { FsrsState = FlashcardFsrsState.Review, DueDate = now.AddDays(5) });
        await h.AddCardAsync(FlashcardStoreHarness.Card("new1", deckId, "new 1", "x"),
            FlashcardSchedule.NewFor("new1", now.AddDays(-200)));
        await h.AddCardAsync(FlashcardStoreHarness.Card("overdue", deckId, "overdue", "x"),
            FlashcardSchedule.NewFor("overdue", now) with { FsrsState = FlashcardFsrsState.Review, DueDate = now.AddDays(-3) });
        await h.AddCardAsync(FlashcardStoreHarness.Card("susp", deckId, "suspended", "x", FlashcardCardState.Suspended),
            FlashcardSchedule.NewFor("susp", now.AddDays(-300)));

        var page = await h.Store.ReadAsync((conn, ct) => h.Cards.GetPageAsync(
            conn, new FlashcardCardQuery(deckId), now, ct));
        Assert.Equal(new[] { "overdue", "new1", "later", "susp" }, page.Items.Select(i => i.Card.Id).ToArray());

        var due = await h.Store.ReadAsync((conn, ct) => h.Cards.GetPageAsync(
            conn, new FlashcardCardQuery(deckId, State: FlashcardCardStateFilter.Due), now, ct));
        Assert.Equal(new[] { "overdue" }, due.Items.Select(i => i.Card.Id).ToArray());
    }

    [Fact]
    public async Task PagedQuery_IntroPosition_RanksUnburiedActiveNewCardsInQueueOrder()
    {
        await using var h = new FlashcardStoreHarness();
        var deckId = await h.SeedDeckAsync();
        var now = DateTimeOffset.UtcNow;

        async Task Add(string id, DateTimeOffset due, FlashcardFsrsState state = FlashcardFsrsState.New,
            FlashcardCardState cardState = FlashcardCardState.Active, DateTimeOffset? buriedUntil = null)
        {
            await h.AddCardAsync(FlashcardStoreHarness.Card(id, deckId, id, "x", cardState),
                FlashcardSchedule.NewFor(id, due) with { FsrsState = state, BuriedUntil = buriedUntil });
        }

        await Add("n3", now.AddDays(-100));
        await Add("n1", now.AddDays(-300));
        await Add("buried", now.AddDays(-250), buriedUntil: now.AddHours(5));
        await Add("n2", now.AddDays(-200));
        await Add("susp", now.AddDays(-400), cardState: FlashcardCardState.Suspended);
        await Add("learn", now.AddDays(-1), FlashcardFsrsState.Learning);
        await Add("expired", now.AddDays(-150), buriedUntil: now.AddHours(-1));

        async Task<Dictionary<string, int?>> Positions(FlashcardCardQuery query)
        {
            var page = await h.Store.ReadAsync((conn, ct) => h.Cards.GetPageAsync(conn, query, now, ct));
            return page.Items.ToDictionary(i => i.Card.Id, i => i.IntroPosition);
        }

        var all = await Positions(new FlashcardCardQuery(deckId));
        Assert.Equal(0, all["n1"]);
        Assert.Equal(1, all["n2"]);
        Assert.Equal(2, all["expired"]);
        Assert.Equal(3, all["n3"]);
        Assert.Null(all["buried"]);
        Assert.Null(all["susp"]);
        Assert.Null(all["learn"]);

        var desc = await Positions(new FlashcardCardQuery(deckId, SortDescending: true));
        Assert.Equal(all, desc);

        var secondPage = await Positions(new FlashcardCardQuery(deckId, Offset: 5, Limit: 2));
        Assert.Equal(2, secondPage.Count);
        Assert.All(secondPage, pair => Assert.Equal(all[pair.Key], pair.Value));

        var browse = await Positions(new FlashcardCardQuery(null));
        Assert.All(browse.Values, position => Assert.Null(position));
    }

    [Fact]
    public async Task PagedQuery_IntroPosition_IgnoresOtherDecksTrashAndPageFilters()
    {
        await using var h = new FlashcardStoreHarness();
        var deckId = await h.SeedDeckAsync();
        var otherDeck = await h.SeedDeckAsync("deck-2");
        var now = DateTimeOffset.UtcNow;
        var sameDay = now.AddDays(-50);

        async Task Add(string id, string deck, DateTimeOffset due, FlashcardFsrsState state = FlashcardFsrsState.New)
        {
            await h.AddCardAsync(FlashcardStoreHarness.Card(id, deck, id, "x"),
                FlashcardSchedule.NewFor(id, due) with { FsrsState = state });
        }

        await Add("b-tie", deckId, sameDay);
        await Add("a-tie", deckId, sameDay);
        await Add("first", deckId, now.AddDays(-90));
        await Add("trashed", deckId, now.AddDays(-80));
        await Add("other", otherDeck, now.AddDays(-95));
        await Add("review", deckId, now.AddDays(-1), FlashcardFsrsState.Review);
        await Add("last", deckId, now.AddDays(-10));
        await h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "UPDATE FlashcardCards SET TrashId = 'trash-1' WHERE Id = 'trashed';";
            await cmd.ExecuteNonQueryAsync(ct);
        });

        async Task<Dictionary<string, int?>> Positions(FlashcardCardQuery query)
        {
            var page = await h.Store.ReadAsync((conn, ct) => h.Cards.GetPageAsync(conn, query, now, ct));
            return page.Items.ToDictionary(i => i.Card.Id, i => i.IntroPosition);
        }

        var all = await Positions(new FlashcardCardQuery(deckId));
        Assert.Equal(new Dictionary<string, int?>
        {
            ["first"] = 0, ["a-tie"] = 1, ["b-tie"] = 2, ["last"] = 3, ["review"] = null,
        }, all);

        var newOnly = await Positions(new FlashcardCardQuery(deckId, State: FlashcardCardStateFilter.New, Sort: FlashcardCardSort.Front));
        Assert.Equal(new Dictionary<string, int?> { ["first"] = 0, ["a-tie"] = 1, ["b-tie"] = 2, ["last"] = 3 }, newOnly);

        var tail = await Positions(new FlashcardCardQuery(deckId, Sort: FlashcardCardSort.Created, SortDescending: true, Offset: 3, Limit: 2));
        Assert.Equal(2, tail.Count);
        Assert.All(tail, pair => Assert.Equal(all[pair.Key], pair.Value));
    }

    [Fact]
    public async Task DailyStats_UsesCallerFrozenDayKey_AndAccumulates()
    {
        await using var h = new FlashcardStoreHarness();
        var deckId = await h.SeedDeckAsync();

        await h.Store.WriteAsync((conn, tx, ct) => h.DailyStats.IncrementAsync(conn, tx, deckId, "2026-07-06", 3, 10, ct));
        await h.Store.WriteAsync((conn, tx, ct) => h.DailyStats.IncrementAsync(conn, tx, deckId, "2026-07-06", 2, 5, ct));
        await h.Store.WriteAsync((conn, tx, ct) => h.DailyStats.IncrementAsync(conn, tx, deckId, "2026-07-07", 1, 1, ct));

        var day6 = await h.Store.ReadAsync((conn, ct) => h.DailyStats.GetAsync(conn, deckId, "2026-07-06", ct));
        var day7 = await h.Store.ReadAsync((conn, ct) => h.DailyStats.GetAsync(conn, deckId, "2026-07-07", ct));

        Assert.Equal(5, day6.NewIntroduced);
        Assert.Equal(15, day6.ReviewsDone);
        Assert.Equal(1, day7.NewIntroduced);
    }

    [Fact]
    public async Task ForeignKeys_CascadeDeleteCards_WhenDeckDeleted()
    {
        await using var h = new FlashcardStoreHarness();
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "f", "b"),
            FlashcardSchedule.NewFor("c1", DateTimeOffset.UtcNow));

        await h.Store.WriteAsync((conn, tx, ct) => h.Decks.DeleteAsync(conn, tx, deckId, ct));

        var card = await h.Store.ReadAsync((conn, ct) => h.Cards.GetAsync(conn, "c1", ct));
        var sched = await h.Store.ReadAsync((conn, ct) => h.Schedules.GetAsync(conn, "c1", ct));
        Assert.Null(card);
        Assert.Null(sched);
    }

    [Fact]
    public async Task DailyStats_Increment_FloorsAtZero_AndNeverGoesNegative()
    {
        await using var h = new FlashcardStoreHarness();
        var deckId = await h.SeedDeckAsync();

        await h.Store.WriteAsync((conn, tx, ct) => h.DailyStats.IncrementAsync(conn, tx, deckId, "2026-07-06", -1, -3, ct));
        var floored = await h.Store.ReadAsync((conn, ct) => h.DailyStats.GetAsync(conn, deckId, "2026-07-06", ct));
        Assert.Equal(0, floored.NewIntroduced);
        Assert.Equal(0, floored.ReviewsDone);

        await h.Store.WriteAsync((conn, tx, ct) => h.DailyStats.IncrementAsync(conn, tx, deckId, "2026-07-06", 2, 5, ct));
        await h.Store.WriteAsync((conn, tx, ct) => h.DailyStats.IncrementAsync(conn, tx, deckId, "2026-07-06", -5, -9, ct));
        var afterOvershoot = await h.Store.ReadAsync((conn, ct) => h.DailyStats.GetAsync(conn, deckId, "2026-07-06", ct));
        Assert.Equal(0, afterOvershoot.NewIntroduced);
        Assert.Equal(0, afterOvershoot.ReviewsDone);
    }
}
