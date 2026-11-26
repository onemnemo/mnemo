using System;
using System.Threading.Tasks;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Mnemo.Infrastructure.Tests.Proofing;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

public sealed class StudyDayServiceTests
{
    private static readonly DateTimeOffset Instant = new(2026, 3, 11, 1, 30, 0, TimeSpan.Zero);

    private static async Task<(StudyDayService Service, FlashcardPresetService Presets)> CreateAsync(
        FlashcardStoreHarness h, MemorySettings settings)
    {
        var presets = new FlashcardPresetService(h.Store, h.Presets, h.Decks, h.Clock);
        await presets.GetOrCreateStandardAsync();
        return (new StudyDayService(presets, settings, h.Clock), presets);
    }

    [Fact]
    public async Task WithNothingStored_TheStandardProfilesHourApplies()
    {
        await using var h = new FlashcardStoreHarness(Instant);
        var (service, presets) = await CreateAsync(h, new MemorySettings());
        var standard = await presets.GetOrCreateStandardAsync();
        await presets.SavePresetAsync(standard with { NextDayStartsAtHour = 6 });

        Assert.Equal(6, await service.GetDayStartHourAsync());
    }

    [Fact]
    public async Task TheAppSettingWinsOverEveryProfile()
    {
        await using var h = new FlashcardStoreHarness(Instant);
        var settings = new MemorySettings().Seed(IStudyDayService.DayStartSettingKey, "0");
        var (service, presets) = await CreateAsync(h, settings);
        var standard = await presets.GetOrCreateStandardAsync();
        await presets.SavePresetAsync(standard with { NextDayStartsAtHour = 6 });

        Assert.Equal(0, await service.GetDayStartHourAsync());
        Assert.Equal(new DateOnly(2026, 3, 11), await service.DayOfAsync(Instant));
    }

    [Theory]
    [InlineData("24")]
    [InlineData("-1")]
    [InlineData("late")]
    [InlineData("")]
    public async Task AnUnreadableSetting_FallsBackToTheStandardProfile(string stored)
    {
        await using var h = new FlashcardStoreHarness(Instant);
        var settings = new MemorySettings().Seed(IStudyDayService.DayStartSettingKey, stored);
        var (service, _) = await CreateAsync(h, settings);

        Assert.Equal(4, await service.GetDayStartHourAsync());
    }
}
