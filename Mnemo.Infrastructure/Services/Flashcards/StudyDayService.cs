using System;
using System.Globalization;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Flashcards;

/// <inheritdoc />
/// <remarks>
/// A day has to be one thing: analytics counts every deck into a single row per day, so a per-deck
/// hour would file one evening's study under two different days. The hour is an app setting. Until
/// it is set, the seeded Standard profile answers, because it always exists and deleting it is
/// refused. Scheduling profiles keep their own copy of the hour for older builds and old backups.
/// </remarks>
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

    /// <inheritdoc />
    public async ValueTask<int> GetDayStartHourAsync(CancellationToken cancellationToken = default)
    {
        var stored = await _settings
            .GetAsync<string?>(IStudyDayService.DayStartSettingKey, null)
            .ConfigureAwait(false);
        if (TryParseHour(stored, out var hour))
            return hour;

        // Read rather than seeded: recording a statistic must not create a scheduling profile as a
        // side effect, and a collection that has never opened flashcards still has to have a day.
        var standard = await _presets
            .GetPresetAsync(FlashcardPreset.StandardPresetId, cancellationToken)
            .ConfigureAwait(false);
        return standard?.DayStartHour ?? FlashcardPreset.DefaultNextDayStartsAtHour;
    }

    /// <summary>Reads a stored hour, refusing anything outside 0 to 23.</summary>
    public static bool TryParseHour(string? text, out int hour) =>
        int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out hour) && hour is >= 0 and <= 23;

    /// <inheritdoc />
    public async ValueTask<DateOnly> DayOfAsync(DateTimeOffset instant, CancellationToken cancellationToken = default) =>
        _clock.DayOf(instant, await GetDayStartHourAsync(cancellationToken).ConfigureAwait(false));

    /// <inheritdoc />
    public ValueTask<DateOnly> TodayAsync(CancellationToken cancellationToken = default) =>
        DayOfAsync(_clock.Now, cancellationToken);

    /// <inheritdoc />
    public async ValueTask<string> KeyForAsync(DateTimeOffset instant, CancellationToken cancellationToken = default) =>
        IStudyDayService.KeyOf(await DayOfAsync(instant, cancellationToken).ConfigureAwait(false));

    /// <inheritdoc />
    public ValueTask<string> TodayKeyAsync(CancellationToken cancellationToken = default) =>
        KeyForAsync(_clock.Now, cancellationToken);
}
