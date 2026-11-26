using System;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Trash;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Mnemo.Infrastructure.Tests.Proofing;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>The optional limit across all decks, on top of each deck's own preset.</summary>
public sealed class FlashcardSharedLimitTests
{
    private static MemorySettings Settings(bool on, int newPerDay = 30, int reviewsPerDay = 300) =>
        new MemorySettings()
            .Seed(FlashcardSharedBudget.EnabledKey, on)
            .Seed(FlashcardSharedBudget.NewPerDayKey, newPerDay.ToString())
            .Seed(FlashcardSharedBudget.ReviewsPerDayKey, reviewsPerDay.ToString());

    private static FlashcardStudyService Study(FlashcardStoreHarness h, MemorySettings settings) =>
        new(h.Store, h.Decks, h.Schedules, h.Presets, h.Reviews, h.DailyStats, h.Cards, h.Facts,
            new FsrsScheduler(h.Clock), h.Clock,
            new FlashcardSharedBudget(settings, h.Decks, h.Presets, h.DailyStats, h.Clock));

    private static FlashcardLibraryService Library(FlashcardStoreHarness h, MemorySettings settings) =>
        new(h.Store, h.Folders, h.Decks, h.Cards, h.Facts, h.Schedules, h.Reviews, h.DailyStats, h.Presets, h.Clock,
            null, new FlashcardSharedBudget(settings, h.Decks, h.Presets, h.DailyStats, h.Clock));

    /// <summary>A deck of new cards under a preset that allows <paramref name="ownNewPerDay"/> a day.</summary>
    private static async Task<string> NewCardDeckAsync(FlashcardStoreHarness h, string name, int cards, int ownNewPerDay = 50)
    {
        var presets = new FlashcardPresetService(h.Store, h.Presets, h.Decks, h.Clock);
        var preset = await presets.SavePresetAsync(FlashcardPreset.CreateStandard(DateTimeOffset.UtcNow)
            with { Id = $"p-{name}", Name = $"P {name}", NewPerDay = ownNewPerDay });
        var deck = await Library(h, Settings(false)).CreateDeckAsync(name, null, preset.Id);
        await new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock).CreateCardsAsync(
            deck.Id,
            Enumerable.Range(0, cards)
                .Select(i => new FlashcardCardDraft(deck.Id, FlashcardType.Classic, $"{name}{i}", "A", [], []))
                .ToArray());
        return deck.Id;
    }

    private static async Task<int> StudyThroughAsync(FlashcardStudyService study, string deckId)
    {
        var session = await study.StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        var total = session.Progress.Total;
        while (!session.IsFinished)
            await session.GradeAsync(FlashcardReviewGrade.Easy);
        return total;
    }

    [Fact]
    public async Task WhenOff_NothingChanges()
    {
        await using var h = new FlashcardStoreHarness();
        var settings = Settings(on: false, newPerDay: 3);
        var a = await NewCardDeckAsync(h, "A", 4);
        var b = await NewCardDeckAsync(h, "B", 4);
        var study = Study(h, settings);

        Assert.Equal(8, (await study.GetAggregateDueCountsAsync()).New);
        Assert.Equal(4, await StudyThroughAsync(study, a));
        Assert.Equal(4, await StudyThroughAsync(study, b));
    }

    [Fact]
    public async Task WhenOn_StudyingDeckAfterDeckStopsAtTheSharedBudget()
    {
        await using var h = new FlashcardStoreHarness();
        var settings = Settings(on: true, newPerDay: 5);
        var a = await NewCardDeckAsync(h, "A", 4);
        var b = await NewCardDeckAsync(h, "B", 4);
        var study = Study(h, settings);

        Assert.Equal(4, await StudyThroughAsync(study, a));
        Assert.Equal(1, await StudyThroughAsync(study, b));

        var again = await study.StartSessionAsync(new FlashcardSessionRequest(b, FlashcardSessionMode.Review));
        Assert.Equal(0, again.Progress.Total);
    }

    [Fact]
    public async Task WhenOn_TheSumOfTheDueCountsIsCapped()
    {
        await using var h = new FlashcardStoreHarness();
        var settings = Settings(on: true, newPerDay: 5);
        await NewCardDeckAsync(h, "A", 4);
        await NewCardDeckAsync(h, "B", 4);
        var study = Study(h, settings);

        Assert.Equal(5, (await study.GetAggregateDueCountsAsync()).New);

        var decks = await Library(h, settings).ListDecksAsync();
        Assert.Equal(5, decks.Sum(deck => deck.DueCounts.New));
    }

    [Fact]
    public async Task WhenOn_TheTilesAndTheTotalAgreeForNewCardsAndReviews()
    {
        await using var h = new FlashcardStoreHarness();
        var settings = Settings(on: true, newPerDay: 5, reviewsPerDay: 6);
        foreach (var name in new[] { "A", "B", "C" })
        {
            await NewCardDeckAsync(h, name, 3);
            var deckId = (await Library(h, Settings(false)).ListDecksAsync()).Single(d => d.Header.Name == name).Header.Id;
            for (var i = 0; i < 4; i++)
                await AddReviewCardAsync(h, deckId, $"{name}-r{i}");
        }

        var tiles = await Library(h, settings).ListDecksAsync();
        var total = await Study(h, settings).GetAggregateDueCountsAsync();

        Assert.Equal(5, tiles.Sum(deck => deck.DueCounts.New));
        Assert.Equal(6, tiles.Sum(deck => deck.DueCounts.Due));
        Assert.Equal(5, total.New);
        Assert.Equal(6, total.Due);

        // A deck that the shared limit has already used up shows nothing, so Study all has nothing to queue for it.
        Assert.Contains(tiles, deck => deck.DueCounts.New == 0 && deck.DueCounts.Due == 0);
        foreach (var tile in tiles)
        {
            var single = await Library(h, settings).GetDeckAsync(tile.Header.Id);
            Assert.Equal(tile.DueCounts, single!.DueCounts);
            Assert.Equal(tile.DueCounts, await Study(h, settings).GetDueCountsAsync(tile.Header.Id));
        }
    }

    private static Task AddReviewCardAsync(FlashcardStoreHarness h, string deckId, string id)
    {
        var now = DateTimeOffset.UtcNow;
        var schedule = new FlashcardSchedule(id, now.AddDays(-1), 10, 5, 3, 0, FlashcardFsrsState.Review, 0, now.AddDays(-8));
        return h.AddCardAsync(FlashcardStoreHarness.Card(id, deckId, $"Front {id}", $"Back {id}"), schedule);
    }

    [Fact]
    public async Task WhenOn_ADecksOwnLowerLimitStillWins()
    {
        await using var h = new FlashcardStoreHarness();
        var settings = Settings(on: true, newPerDay: 30);
        var a = await NewCardDeckAsync(h, "A", 6, ownNewPerDay: 2);
        var study = Study(h, settings);

        Assert.Equal(2, (await study.GetDueCountsAsync(a)).New);
        Assert.Equal(2, (await study.GetAggregateDueCountsAsync()).New);
        Assert.Equal(2, await StudyThroughAsync(study, a));
    }

    private static FlashcardStudyService StudyWithDay(FlashcardStoreHarness h, MemorySettings settings, int appHour) =>
        new(h.Store, h.Decks, h.Schedules, h.Presets, h.Reviews, h.DailyStats, h.Cards, h.Facts,
            new FsrsScheduler(h.Clock), h.Clock,
            new FlashcardSharedBudget(settings, h.Decks, h.Presets, h.DailyStats, h.Clock),
            AppStudyDay(h, appHour));

    private static IStudyDayService AppStudyDay(FlashcardStoreHarness h, int hour) =>
        new StudyDayService(
            new FlashcardPresetService(h.Store, h.Presets, h.Decks, h.Clock),
            new MemorySettings().Seed(IStudyDayService.DayStartSettingKey, hour.ToString()),
            h.Clock);

    private static async Task AssertTrashingKeepsTheShareAsync(FlashcardStoreHarness h, FlashcardStudyService study, string studied, string other)
    {
        Assert.Equal(4, await StudyThroughAsync(study, studied));
        Assert.Equal(1, (await study.GetDueCountsAsync(other)).New);

        await h.Trash.DeleteAsync([new TrashDeleteRequest(FlashcardDeckTrashSource.TrashKind, studied)]);

        Assert.Equal(1, (await study.GetDueCountsAsync(other)).New);
        Assert.Equal(1, (await study.GetAggregateDueCountsAsync()).New);
    }

    [Fact]
    public async Task WhenOn_TrashingAStudiedDeckDoesNotGiveItsShareBack()
    {
        await using var h = new FlashcardStoreHarness();
        var settings = Settings(on: true, newPerDay: 5);
        var a = await NewCardDeckAsync(h, "A", 4);
        var b = await NewCardDeckAsync(h, "B", 4);

        await AssertTrashingKeepsTheShareAsync(h, Study(h, settings), a, b);
    }

    [Fact]
    public async Task WhenOnWithAnAppStudyDay_TrashingAStudiedDeckDoesNotGiveItsShareBack()
    {
        await using var h = new FlashcardStoreHarness();
        var settings = Settings(on: true, newPerDay: 5);
        var a = await NewCardDeckAsync(h, "A", 4);
        var b = await NewCardDeckAsync(h, "B", 4);

        await AssertTrashingKeepsTheShareAsync(h, StudyWithDay(h, settings, 4), a, b);
    }

    [Fact]
    public async Task WhenOnWithAnAppStudyDay_APresetHourThatDiffersDoesNotSplitTheDay()
    {
        // 06:00 is today for a preset that rolls over at 4 and yesterday for an app day that rolls over at 9.
        await using var h = new FlashcardStoreHarness(new DateTimeOffset(2026, 3, 10, 6, 0, 0, TimeSpan.Zero));
        var settings = Settings(on: true, newPerDay: 5);
        var a = await NewCardDeckAsync(h, "A", 4);
        var b = await NewCardDeckAsync(h, "B", 4);

        await AssertTrashingKeepsTheShareAsync(h, StudyWithDay(h, settings, 9), a, b);
    }

    [Fact]
    public async Task WhenOn_ADeletedStudiedDeckStillCountsAgainstTheShareWithOrWithoutAnAppStudyDay()
    {
        foreach (var appHour in new int?[] { null, 4 })
        {
            await using var h = new FlashcardStoreHarness();
            var settings = Settings(on: true, newPerDay: 5);
            var a = await NewCardDeckAsync(h, "A", 4);
            var b = await NewCardDeckAsync(h, "B", 4);
            var study = appHour is { } hour ? StudyWithDay(h, settings, hour) : Study(h, settings);
            Assert.Equal(4, await StudyThroughAsync(study, a));

            Assert.True(await Library(h, settings).DeleteDeckAsync(a));

            Assert.Equal(1, (await study.GetDueCountsAsync(b)).New);
        }
    }
}
