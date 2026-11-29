using System;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

public sealed class FlashcardForecastTests
{
    private static readonly DateTimeOffset Now = new(2026, 3, 5, 9, 30, 0, TimeSpan.Zero);

    private static readonly DateTimeOffset LateEvening = new(2026, 3, 5, 23, 30, 0, TimeSpan.Zero);

    private static readonly TimeZoneInfo NineEast =
        TimeZoneInfo.CreateCustomTimeZone("test-plus-9", TimeSpan.FromHours(9), "UTC+9", "UTC+9");

    [Fact]
    public async Task Forecast_ReturnsOneEntryPerDay_StartingToday()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync();
        var study = NewStudy(h);

        var forecast = await study.GetReviewForecastAsync(14);

        Assert.Equal(14, forecast.Count);
        Assert.Equal(DateOnly.FromDateTime(Now.UtcDateTime), forecast[0].Day);
        Assert.Equal(
            Enumerable.Range(0, 14).Select(offset => forecast[0].Day.AddDays(offset)),
            forecast.Select(day => day.Day));
    }

    [Fact]
    public async Task Forecast_BucketsScheduledCardsByTheirDueDay()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        var today = Now.UtcDateTime.Date;

        await AddScheduledAsync(h, deckId, "c1", today.AddDays(2).AddHours(5));
        await AddScheduledAsync(h, deckId, "c2", today.AddDays(2).AddHours(21));
        await AddScheduledAsync(h, deckId, "c3", today.AddDays(5));

        var forecast = await NewStudy(h).GetReviewForecastAsync(7);

        Assert.Equal(2, forecast[2].Due);
        Assert.Equal(1, forecast[5].Due);
        Assert.Equal(0, forecast[3].Due);
    }

    [Fact]
    public async Task Forecast_CountsOverdueCardsInTodaysColumn()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();

        await AddScheduledAsync(h, deckId, "late", Now.UtcDateTime.AddDays(-3));

        var forecast = await NewStudy(h).GetReviewForecastAsync(7);

        Assert.Equal(1, forecast[0].Due);
        Assert.All(forecast.Skip(1), day => Assert.Equal(0, day.Due));
    }

    [Fact]
    public async Task Forecast_ExcludesNewAndSuspendedCardsFromFutureDays()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        var due = Now.UtcDateTime.Date.AddDays(3);

        await AddScheduledAsync(h, deckId, "fresh", due, FlashcardFsrsState.New);
        await AddScheduledAsync(h, deckId, "hidden", due, state: FlashcardFsrsState.Review, cardState: FlashcardCardState.Suspended);
        await AddScheduledAsync(h, deckId, "real", due);

        var forecast = await NewStudy(h).GetReviewForecastAsync(7);

        Assert.Equal(1, forecast[3].Due);
    }

    [Fact]
    public async Task Forecast_TodayMatchesTheDueTodayBanner()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        var cards = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);
        await cards.CreateCardsAsync(deckId, Enumerable.Range(0, 4)
            .Select(i => new FlashcardCardDraft(deckId, FlashcardType.Classic, $"Q{i}", "A",
                Array.Empty<string>(), Array.Empty<FlashcardAttachment>()))
            .ToArray());
        await AddScheduledAsync(h, deckId, "due-now", Now.UtcDateTime.AddMinutes(-5));
        var study = NewStudy(h);

        var banner = await study.GetAggregateDueCountsAsync();
        var forecast = await study.GetReviewForecastAsync(7);

        Assert.Equal(banner.New, forecast[0].New);
        Assert.Equal(banner.Learning + banner.Due, forecast[0].Due);
    }

    [Theory]
    [InlineData(0, 1)]
    [InlineData(-4, 1)]
    [InlineData(500, 90)]
    public async Task Forecast_ClampsTheWindow(int requested, int expected)
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync();

        var forecast = await NewStudy(h).GetReviewForecastAsync(requested);

        Assert.Equal(expected, forecast.Count);
    }

    [Fact]
    public async Task Forecast_ColumnsFollowTheUsersZone_NotUtc()
    {
        await using var h = new FlashcardStoreHarness(LateEvening, NineEast);
        var deckId = await h.SeedDeckAsync();

        await AddScheduledAsync(h, deckId, "local-seventh", new DateTime(2026, 3, 7, 12, 0, 0));
        await AddScheduledAsync(h, deckId, "local-eighth", new DateTime(2026, 3, 7, 16, 0, 0));

        var forecast = await NewStudy(h).GetReviewForecastAsync(7);

        Assert.Equal(new DateOnly(2026, 3, 6), forecast[0].Day);
        Assert.Equal(1, forecast[1].Due);
        Assert.Equal(1, forecast[2].Due);
    }

    [Fact]
    public async Task DeckForecasts_KeepEachDecksDaysApart()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var first = await h.SeedDeckAsync("deck-1");
        var second = await h.SeedDeckAsync("deck-2");
        var empty = await h.SeedDeckAsync("deck-3");
        var today = Now.UtcDateTime.Date;

        await AddScheduledAsync(h, first, "a1", today.AddDays(2).AddHours(5));
        await AddScheduledAsync(h, first, "a2", today.AddDays(2).AddHours(9));
        await AddScheduledAsync(h, second, "b1", today.AddDays(4).AddHours(5));
        await AddScheduledAsync(h, second, "b-late", Now.UtcDateTime.AddDays(-1));

        var forecasts = await NewStudy(h).GetDeckForecastsAsync(7);

        Assert.Equal(3, forecasts.Count);
        Assert.Equal([0, 0, 2, 0, 0, 0, 0], forecasts[first].Select(d => d.Due));
        Assert.Equal([1, 0, 0, 0, 1, 0, 0], forecasts[second].Select(d => d.Due));
        Assert.All(forecasts[empty], day => Assert.Equal(0, day.Due));
        Assert.All(forecasts.Values, days => Assert.Equal(7, days.Count));
    }

    [Fact]
    public async Task DeckForecasts_TodayAddsUpToTheLibraryForecast()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var first = await h.SeedDeckAsync("deck-1");
        var second = await h.SeedDeckAsync("deck-2");
        await AddScheduledAsync(h, first, "a", Now.UtcDateTime.AddMinutes(-5));
        await AddScheduledAsync(h, second, "b", Now.UtcDateTime.AddMinutes(-5));
        await AddScheduledAsync(h, second, "c", Now.UtcDateTime.Date.AddDays(3).AddHours(6));
        var study = NewStudy(h);

        var all = await study.GetReviewForecastAsync(7);
        var perDeck = await study.GetDeckForecastsAsync(7);

        for (var i = 0; i < 7; i++)
            Assert.Equal(all[i].Due, perDeck.Values.Sum(days => days[i].Due));
    }

    [Theory]
    [InlineData(0, 1)]
    [InlineData(500, 90)]
    public async Task DeckForecasts_ClampTheWindow(int requested, int expected)
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();

        var forecasts = await NewStudy(h).GetDeckForecastsAsync(requested);

        Assert.Equal(expected, forecasts[deckId].Count);
    }

    private static Task AddScheduledAsync(
        FlashcardStoreHarness h,
        string deckId,
        string cardId,
        DateTime dueUtc,
        FlashcardFsrsState state = FlashcardFsrsState.Review,
        FlashcardCardState cardState = FlashcardCardState.Active)
    {
        var due = new DateTimeOffset(DateTime.SpecifyKind(dueUtc, DateTimeKind.Utc));
        return h.AddCardAsync(
            FlashcardStoreHarness.Card(cardId, deckId, "Q", "A", cardState),
            new FlashcardSchedule(cardId, due, 6, 5, 1, 0, state, 0, null));
    }

    private static FlashcardStudyService NewStudy(FlashcardStoreHarness h) =>
        new(h.Store, h.Decks, h.Schedules, h.Presets, h.Reviews, h.DailyStats, h.Cards, h.Facts, new FsrsScheduler(h.Clock), h.Clock);
}
