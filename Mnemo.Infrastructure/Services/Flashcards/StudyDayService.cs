using System;
using System.Globalization;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Flashcards;

/// <summary>The seeded Standard profile supplies the hour until the setting is stored.</summary>
public sealed class StudyDayService : IStudyDayService
{
    private readonly IFlashcardPresetService _presets;
    private readonly ISettingsService _settings;
    private readonly FlashcardClock _clock;

    public StudyDayService(IFlashcardPresetService presets, ISettingsService settings, FlashcardClock clock)
    {
        ArgumentNullException.ThrowIfNull(presets);
        ArgumentNullException.ThrowIfNull(settings);
        ArgumentNullException.ThrowIfNull(clock);
        _presets = presets;
        _settings = settings;
        _clock = clock;
    }

    public async ValueTask<int> GetDayStartHourAsync(CancellationToken cancellationToken = default)
    {
        var stored = await _settings
            .GetAsync<string?>(IStudyDayService.DayStartSettingKey, null)
            .ConfigureAwait(false);
        if (TryParseHour(stored, out var hour))
            return hour;

        // Read rather than seeded so that recording a statistic does not create a scheduling profile.
        var standard = await _presets
            .GetPresetAsync(FlashcardPreset.StandardPresetId, cancellationToken)
            .ConfigureAwait(false);
        return standard?.DayStartHour ?? FlashcardPreset.DefaultNextDayStartsAtHour;
    }

    public static bool TryParseHour(string? text, out int hour) =>
        int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out hour) && hour is >= 0 and <= 23;

    public async ValueTask<DateOnly> DayOfAsync(DateTimeOffset instant, CancellationToken cancellationToken = default) =>
        _clock.DayOf(instant, await GetDayStartHourAsync(cancellationToken).ConfigureAwait(false));

    public ValueTask<DateOnly> TodayAsync(CancellationToken cancellationToken = default) =>
        DayOfAsync(_clock.Now, cancellationToken);

    public async ValueTask<string> KeyForAsync(DateTimeOffset instant, CancellationToken cancellationToken = default) =>
        IStudyDayService.KeyOf(await DayOfAsync(instant, cancellationToken).ConfigureAwait(false));

    public ValueTask<string> TodayKeyAsync(CancellationToken cancellationToken = default) =>
        KeyForAsync(_clock.Now, cancellationToken);
}
