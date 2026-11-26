using System;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Mnemo.Infrastructure.Tests.Proofing;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>Whatever hour a deck's own preset holds, the study day hour decides the day.</summary>
public sealed class StudyDayHourTests
{
    // Half past one in the morning UTC. Rolling over at midnight this is the 11th, at four or nine the 10th.
    private static readonly DateTimeOffset Instant = new(2026, 3, 11, 1, 30, 0, TimeSpan.Zero);

    private static async Task<(FlashcardStudyService Study, string DeckId)> SetUpAsync(
        FlashcardStoreHarness h, MemorySettings settings)
    {
        var presets = new FlashcardPresetService(h.Store, h.Presets, h.Decks, h.Clock);
        await presets.GetOrCreateStandardAsync();
        var late = await presets.SavePresetAsync(
            FlashcardPreset.CreateStandard(Instant) with { Id = "late", Name = "Late", NextDayStartsAtHour = 9 });
        var library = new FlashcardLibraryService(
            h.Store, h.Folders, h.Decks, h.Cards, h.Facts, h.Schedules, h.Reviews, h.DailyStats, h.Presets, h.Clock);
        var deck = await library.CreateDeckAsync("Late deck", null, late.Id);
        await new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock).CreateCardAsync(
            new FlashcardCardDraft(deck.Id, FlashcardType.Classic, "Q", "A", [], []));

        var studyDay = new StudyDayService(presets, settings, h.Clock);
        var study = new FlashcardStudyService(
            h.Store, h.Decks, h.Schedules, h.Presets, h.Reviews, h.DailyStats, h.Cards, h.Facts,
            new FsrsScheduler(h.Clock), h.Clock, null, studyDay);
        return (study, deck.Id);
    }

    private static async Task<FlashcardDailyStat> StatAsync(FlashcardStoreHarness h, string deckId, string day) =>
        await h.Store.ReadAsync((c, ct) => h.DailyStats.GetAsync(c, deckId, day, ct));

    [Fact]
    public async Task TheAppHourDecidesTodaysStatsAndDueDates_NotTheDecksPresetHour()
    {
        await using var h = new FlashcardStoreHarness(Instant);
        var (study, deckId) = await SetUpAsync(h, new MemorySettings().Seed(IStudyDayService.DayStartSettingKey, "0"));

        var session = await study.StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        var cardId = session.Current!.Card.Id;
        await session.GradeAsync(FlashcardReviewGrade.Easy);

        Assert.Equal(1, (await StatAsync(h, deckId, "2026-03-11")).NewIntroduced);
        Assert.Equal(0, (await StatAsync(h, deckId, "2026-03-10")).NewIntroduced);

        var schedule = await study.GetScheduleAsync(cardId);
        Assert.Equal(0, schedule!.DueDate.UtcDateTime.Hour);
    }

    [Fact]
    public async Task WithNoAppHour_TheStandardPresetsHourApplies_NotTheDecksOwn()
    {
        await using var h = new FlashcardStoreHarness(Instant);
        var (study, deckId) = await SetUpAsync(h, new MemorySettings());

        var session = await study.StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Easy);

        // Standard rolls over at four, so 01:30 on the 11th is still the 10th. The deck's nine would say the same,
        // so the due date is what tells them apart.
        Assert.Equal(1, (await StatAsync(h, deckId, "2026-03-10")).NewIntroduced);
        var schedule = await study.GetScheduleAsync((await h.Store.ReadAsync((c, ct) => h.Cards.ListByDeckAsync(c, deckId, ct)))[0].Id);
        Assert.Equal(4, schedule!.DueDate.UtcDateTime.Hour);
    }
}
