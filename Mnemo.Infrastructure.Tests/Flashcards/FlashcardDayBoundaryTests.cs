using System;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

public sealed class FlashcardDayBoundaryTests
{
    private static readonly TimeZoneInfo NineEast =
        TimeZoneInfo.CreateCustomTimeZone("test-plus-9", TimeSpan.FromHours(9), "UTC+9", "UTC+9");

    private static readonly TimeZoneInfo TenWest =
        TimeZoneInfo.CreateCustomTimeZone("test-minus-10", TimeSpan.FromHours(-10), "UTC-10", "UTC-10");

    private static readonly DateTimeOffset LateEvening = new(2026, 3, 5, 23, 30, 0, TimeSpan.Zero);

    [Fact]
    public void StudyDay_FollowsTheUsersZone_NotUtc()
    {
        Assert.Equal("2026-03-06", Key(LateEvening, NineEast, 0));
        Assert.Equal("2026-03-05", Key(LateEvening, TimeZoneInfo.Utc, 0));
        Assert.Equal("2026-03-05", Key(LateEvening, TenWest, 0));

        var afterMidnight = LateEvening.AddHours(1);
        Assert.Equal("2026-03-06", Key(afterMidnight, NineEast, 0));
        Assert.Equal("2026-03-06", Key(afterMidnight, TimeZoneInfo.Utc, 0));
        Assert.Equal("2026-03-05", Key(afterMidnight, TenWest, 0));
    }

    [Fact]
    public void StudyDay_EndsAtTheRolloverHour_NotAtMidnight()
    {
        Assert.Equal("2026-03-05", Key(new DateTimeOffset(2026, 3, 6, 0, 30, 0, TimeSpan.Zero), TimeZoneInfo.Utc, 4));
        Assert.Equal("2026-03-05", Key(new DateTimeOffset(2026, 3, 6, 3, 59, 0, TimeSpan.Zero), TimeZoneInfo.Utc, 4));
        Assert.Equal("2026-03-06", Key(new DateTimeOffset(2026, 3, 6, 4, 0, 0, TimeSpan.Zero), TimeZoneInfo.Utc, 4));

        Assert.Equal("2026-03-06", Key(new DateTimeOffset(2026, 3, 6, 0, 30, 0, TimeSpan.Zero), TimeZoneInfo.Utc, 0));
    }

    [Fact]
    public void DayScaleInterval_LandsAtTheStartOfTheTargetDay()
    {
        var clock = new FlashcardClock(new TestTimeProvider(LateEvening));
        var due = clock.DueAfterDays(LateEvening, 3, 4);

        Assert.Equal(new DateTimeOffset(2026, 3, 8, 4, 0, 0, TimeSpan.Zero), due);
        Assert.Equal(3, clock.DaysBetween(LateEvening, due, 4));
    }

    [Fact]
    public void DayScaleInterval_SurvivesADaylightSavingShift()
    {
        var spring = TimeZoneInfo.CreateCustomTimeZone(
            "test-dst", TimeSpan.FromHours(-5), "test", "test", "test",
            new[]
            {
                TimeZoneInfo.AdjustmentRule.CreateAdjustmentRule(
                    DateTime.MinValue.Date, DateTime.MaxValue.Date, TimeSpan.FromHours(1),
                    TimeZoneInfo.TransitionTime.CreateFloatingDateRule(new DateTime(1, 1, 1, 2, 0, 0), 3, 2, DayOfWeek.Sunday),
                    TimeZoneInfo.TransitionTime.CreateFloatingDateRule(new DateTime(1, 1, 1, 2, 0, 0), 11, 1, DayOfWeek.Sunday)),
            });

        var clock = new FlashcardClock(new TestTimeProvider(LateEvening, spring));
        var saturdayEvening = new DateTimeOffset(2026, 3, 8, 1, 0, 0, TimeSpan.Zero);

        foreach (var hour in new[] { 0, 2, 4 })
        {
            var due = clock.DueAfterDays(saturdayEvening, 2, hour);
            Assert.Equal(2, clock.DaysBetween(saturdayEvening, due, hour));
            Assert.Equal(clock.DayOf(saturdayEvening, hour).AddDays(2), clock.DayOf(due, hour));
        }
    }

    [Fact]
    public async Task Review_CountsAgainstTheStudyDayInTheUsersZone()
    {
        await using var h = new FlashcardStoreHarness(LateEvening, NineEast);
        var deckId = await h.SeedDeckAsync();
        var cards = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);
        await cards.CreateCardAsync(new FlashcardCardDraft(
            deckId, FlashcardType.Classic, "Q", "A", Array.Empty<string>(), Array.Empty<FlashcardAttachment>()));
        var study = Study(h);

        var session = await study.StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Easy);

        var local = await h.Store.ReadAsync((c, ct) => h.DailyStats.GetAsync(c, deckId, "2026-03-06", ct));
        var utcDay = await h.Store.ReadAsync((c, ct) => h.DailyStats.GetAsync(c, deckId, "2026-03-05", ct));
        Assert.Equal(1, local.NewIntroduced);
        Assert.Equal(0, utcDay.NewIntroduced);
    }

    [Fact]
    public async Task Review_IsStampedWithTheInjectedInstant()
    {
        await using var h = new FlashcardStoreHarness(LateEvening);
        var deckId = await h.SeedDeckAsync();
        var cards = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);
        var card = await cards.CreateCardAsync(new FlashcardCardDraft(
            deckId, FlashcardType.Classic, "Q", "A", Array.Empty<string>(), Array.Empty<FlashcardAttachment>()));
        var study = Study(h);

        var session = await study.StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Good);

        Assert.Equal(LateEvening, await ReadReviewedAtAsync(h, card.Id));
    }

    [Fact]
    public async Task TheDayTheCapIsChargedTo_TurnsOverAtTheRolloverHour_NotAtMidnight()
    {
        await using var h = new FlashcardStoreHarness(LateEvening);
        var deckId = await h.SeedDeckAsync();
        var cards = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);
        await cards.CreateCardsAsync(deckId, new[]
        {
            new FlashcardCardDraft(deckId, FlashcardType.Classic, "Q1", "A", Array.Empty<string>(), Array.Empty<FlashcardAttachment>()),
            new FlashcardCardDraft(deckId, FlashcardType.Classic, "Q2", "A", Array.Empty<string>(), Array.Empty<FlashcardAttachment>()),
            new FlashcardCardDraft(deckId, FlashcardType.Classic, "Q3", "A", Array.Empty<string>(), Array.Empty<FlashcardAttachment>()),
        });
        var study = Study(h);

        await GradeOneAsync(study, deckId);

        h.Time.Advance(TimeSpan.FromHours(1));
        await GradeOneAsync(study, deckId);

        h.Time.Advance(TimeSpan.FromHours(4));
        await GradeOneAsync(study, deckId);

        var fifth = await h.Store.ReadAsync((c, ct) => h.DailyStats.GetAsync(c, deckId, "2026-03-05", ct));
        var sixth = await h.Store.ReadAsync((c, ct) => h.DailyStats.GetAsync(c, deckId, "2026-03-06", ct));
        Assert.Equal(2, fifth.NewIntroduced);
        Assert.Equal(1, sixth.NewIntroduced);
    }

    private static string Key(DateTimeOffset instant, TimeZoneInfo zone, int startHour) =>
        new FlashcardClock(new TestTimeProvider(instant, zone)).TodayKey(startHour);

    private static async Task GradeOneAsync(FlashcardStudyService study, string deckId)
    {
        var session = await study.StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Easy);
    }

    private static FlashcardStudyService Study(FlashcardStoreHarness h) =>
        new(h.Store, h.Decks, h.Schedules, h.Presets, h.Reviews, h.DailyStats, h.Cards, h.Facts, new FsrsScheduler(h.Clock), h.Clock);

    private static Task<DateTimeOffset> ReadReviewedAtAsync(FlashcardStoreHarness h, string cardId) =>
        h.Store.ReadAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT ReviewedAt FROM FlashcardReviews WHERE CardId = $card ORDER BY Id DESC LIMIT 1;";
            cmd.Parameters.AddWithValue("$card", cardId);
            var value = (string)(await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false))!;
            return DateTimeOffset.Parse(value, System.Globalization.CultureInfo.InvariantCulture);
        });
}
