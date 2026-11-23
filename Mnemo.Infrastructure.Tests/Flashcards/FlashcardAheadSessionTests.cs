using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>An ahead session studies what falls due on the coming days and nothing else.</summary>
public sealed class FlashcardAheadSessionTests
{
    private static readonly DateTimeOffset Now = new(2026, 3, 5, 9, 30, 0, TimeSpan.Zero);

    [Fact]
    public async Task Three_days_ahead_holds_the_cards_due_on_the_next_three_days_in_due_order()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await SeedAsync(h);

        var session = await Study(h).StartSessionAsync(
            new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review, AheadDays: 3));

        Assert.Equal(new[] { "learning", "tomorrow", "day3" }, Drain(session));
    }

    [Fact]
    public async Task Seven_days_ahead_reaches_further_and_still_leaves_out_today_and_new_cards()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await SeedAsync(h);

        var session = await Study(h).StartSessionAsync(
            new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review, AheadDays: 7));

        Assert.Equal(new[] { "learning", "tomorrow", "day3", "day5" }, Drain(session));
    }

    [Fact]
    public async Task The_queue_is_the_count_the_forecast_gives_for_the_same_days()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await SeedAsync(h);
        var study = Study(h);

        var forecast = (await study.GetDeckForecastsAsync(7))[deckId];
        var session = await study.StartSessionAsync(
            new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review, AheadDays: 3));

        Assert.Equal(forecast.Skip(1).Take(3).Sum(day => day.Due), session.Progress.Total);
    }

    [Fact]
    public async Task Grading_an_ahead_card_writes_its_schedule_like_any_review()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await SeedAsync(h);
        var session = await Study(h).StartSessionAsync(
            new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review, AheadDays: 3));
        var first = session.Current!.Card.Id;

        await session.GradeAsync(FlashcardReviewGrade.Good);

        var after = await h.Store.ReadAsync((conn, ct) => h.Schedules.GetAsync(conn, first, ct));
        Assert.Equal(Now, after!.LastReviewedAt);
        Assert.True(session.WritesSchedule);
    }

    [Fact]
    public async Task A_deck_with_nothing_coming_up_starts_empty()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("fresh", deckId, "Q", "A"), FlashcardSchedule.NewFor("fresh", Now));

        var session = await Study(h).StartSessionAsync(
            new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review, AheadDays: 7));

        Assert.True(session.IsFinished);
        Assert.Equal(0, session.Progress.Total);
    }

    [Fact]
    public async Task Grading_an_ahead_card_does_not_spend_todays_review_cap_and_undo_leaves_it_alone()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await SeedAsync(h);
        var study = Study(h);
        var session = await study.StartSessionAsync(
            new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review, AheadDays: 3));
        var day = h.Clock.TodayKey(FlashcardPreset.CreateStandard(Now).DayStartHour);

        await session.GradeAsync(FlashcardReviewGrade.Good);
        Assert.Equal(0, (await ReviewsDoneAsync(h, deckId, day)));
        Assert.Single(await h.Store.ReadAsync((conn, ct) => h.Reviews.ListAllForDeckAsync(conn, deckId, ct)));

        await session.UndoAsync();
        Assert.Equal(0, (await ReviewsDoneAsync(h, deckId, day)));

        var today = await study.StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await today.GradeAsync(FlashcardReviewGrade.Good);
        Assert.Equal(1, (await ReviewsDoneAsync(h, deckId, day)));
    }

    [Fact]
    public async Task The_window_starts_at_the_decks_day_start_in_a_zone_away_from_utc_and_matches_the_forecast()
    {
        var zone = TimeZoneInfo.CreateCustomTimeZone("plus2", TimeSpan.FromHours(2), "plus2", "plus2");
        // 01:00 local on 6 March, so the study day that began at 04:00 is still the fifth.
        var night = new DateTimeOffset(2026, 3, 5, 23, 0, 0, TimeSpan.Zero);
        await using var h = new FlashcardStoreHarness(night, zone);
        var deckId = await h.SeedDeckAsync();
        await h.Store.WriteAsync((conn, tx, ct) => h.Presets.UpsertAsync(conn, tx, FlashcardPreset.CreateStandard(night), ct));
        var hour = FlashcardPreset.CreateStandard(night).DayStartHour;
        Assert.NotEqual(0, hour);
        var nextStart = h.Clock.StartOf(h.Clock.Today(hour).AddDays(1), hour);
        await AddAsync(h, deckId, "before", FlashcardFsrsState.Review, nextStart.AddMinutes(-1));
        await AddAsync(h, deckId, "first", FlashcardFsrsState.Review, nextStart);
        await AddAsync(h, deckId, "last", FlashcardFsrsState.Review, nextStart.AddDays(3).AddMinutes(-1));
        await AddAsync(h, deckId, "after", FlashcardFsrsState.Review, nextStart.AddDays(3));
        var study = Study(h);

        var session = await study.StartSessionAsync(
            new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review, AheadDays: 3));
        var forecast = (await study.GetDeckForecastsAsync(8))[deckId];

        Assert.Equal(new[] { "first", "last" }, Drain(session));
        Assert.Equal(2, forecast.Skip(1).Take(3).Sum(day => day.Due));
    }

    [Fact]
    public async Task A_sibling_held_back_until_tomorrow_is_in_neither_the_forecast_nor_the_queue()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.Store.WriteAsync((conn, tx, ct) => h.Presets.UpsertAsync(conn, tx, FlashcardPreset.CreateStandard(Now) with { BuryRelated = true }, ct));
        await h.Store.WriteAsync((conn, tx, ct) => h.Facts.UpsertAsync(conn, tx, new FlashcardFact(
            "fact-1", deckId, FlashcardCardType.BasicId,
            new Dictionary<string, string> { [FlashcardCardType.BasicFrontFieldId] = "q", [FlashcardCardType.BasicBackFieldId] = "a" },
            new Dictionary<string, IReadOnlyList<FlashcardAttachment>>(), Array.Empty<string>(), false, null, Now, Now), ct));
        foreach (var (id, due) in new[] { ("a1", Now.AddHours(-1)), ("a2", new DateTimeOffset(2026, 3, 6, 12, 0, 0, TimeSpan.Zero)) })
            await h.AddCardAsync(
                FlashcardStoreHarness.Card(id, deckId, id, "A") with { FactId = "fact-1", LayoutKey = id == "a1" ? "forward" : "reverse" },
                new FlashcardSchedule(id, due, 5, 5, 3, 0, FlashcardFsrsState.Review, 0, Now.AddDays(-10)));
        var study = Study(h);
        Assert.Equal(1, (await study.GetDeckForecastsAsync(8))[deckId].Skip(1).Take(3).Sum(day => day.Due));

        var today = await study.StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await today.GradeAsync(FlashcardReviewGrade.Easy);

        var ahead = await study.StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review, AheadDays: 3));
        Assert.Equal(0, ahead.Progress.Total);
        Assert.Equal(0, (await study.GetDeckForecastsAsync(8))[deckId].Skip(1).Take(3).Sum(day => day.Due));
    }

    private static async Task<int> ReviewsDoneAsync(FlashcardStoreHarness h, string deckId, string day) =>
        (await h.Store.ReadAsync((conn, ct) => h.DailyStats.GetAsync(conn, deckId, day, ct))).ReviewsDone;

    private static IReadOnlyList<string> Drain(Mnemo.Core.Services.IFlashcardSession session)
    {
        var seen = new List<string>();
        foreach (var _ in Enumerable.Range(0, session.Progress.Total))
        {
            seen.Add(session.Current!.Card.Id);
            session.Drop(session.Current.Card.Id);
        }
        return seen;
    }

    private static async Task<string> SeedAsync(FlashcardStoreHarness h)
    {
        var deckId = await h.SeedDeckAsync();
        await AddAsync(h, deckId, "today", FlashcardFsrsState.Review, Now.AddHours(-1));
        await AddAsync(h, deckId, "overdue", FlashcardFsrsState.Review, Now.AddDays(-3));
        await AddAsync(h, deckId, "tomorrow", FlashcardFsrsState.Review, new DateTimeOffset(2026, 3, 6, 7, 0, 0, TimeSpan.Zero));
        await AddAsync(h, deckId, "learning", FlashcardFsrsState.Relearning, new DateTimeOffset(2026, 3, 6, 5, 0, 0, TimeSpan.Zero));
        await AddAsync(h, deckId, "day3", FlashcardFsrsState.Review, new DateTimeOffset(2026, 3, 8, 20, 0, 0, TimeSpan.Zero));
        await AddAsync(h, deckId, "day5", FlashcardFsrsState.Review, new DateTimeOffset(2026, 3, 10, 4, 0, 0, TimeSpan.Zero));
        await AddAsync(h, deckId, "far", FlashcardFsrsState.Review, new DateTimeOffset(2026, 3, 20, 4, 0, 0, TimeSpan.Zero));
        await h.AddCardAsync(FlashcardStoreHarness.Card("fresh", deckId, "Q", "A"), FlashcardSchedule.NewFor("fresh", Now));
        return deckId;
    }

    private static Task AddAsync(FlashcardStoreHarness h, string deckId, string id, FlashcardFsrsState state, DateTimeOffset due) =>
        h.AddCardAsync(
            FlashcardStoreHarness.Card(id, deckId, id, "A"),
            new FlashcardSchedule(id, due, 5, 5, 3, 0, state, 0, Now.AddDays(-10)));

    private static FlashcardStudyService Study(FlashcardStoreHarness h) =>
        new(h.Store, h.Decks, h.Schedules, h.Presets, h.Reviews, h.DailyStats, h.Cards, h.Facts, new FsrsScheduler(h.Clock), h.Clock);
}
