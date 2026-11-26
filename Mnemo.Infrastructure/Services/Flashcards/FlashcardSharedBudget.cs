using System;
using System.Collections.Generic;
using System.Globalization;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;

namespace Mnemo.Infrastructure.Services.Flashcards;

/// <summary>What is left of the shared daily limit, for new cards and for reviews.</summary>
public readonly record struct SharedRemaining(int New, int Reviews);

/// <summary>
/// The optional limit across all decks. When it is switched on, the day's new cards and reviews
/// are counted over every deck and whatever is left caps each deck on top of its own preset.
/// </summary>
public sealed class FlashcardSharedBudget
{
    public const string EnabledKey = "Flashcards.SharedLimit.Enabled";
    public const string NewPerDayKey = "Flashcards.SharedLimit.NewPerDay";
    public const string ReviewsPerDayKey = "Flashcards.SharedLimit.ReviewsPerDay";

    public const int DefaultNewPerDay = 30;
    public const int DefaultReviewsPerDay = 300;
    private const int MaxNewPerDay = 999;
    private const int MaxReviewsPerDay = 9999;

    private readonly ISettingsService _settings;
    private readonly IDeckRepository _decks;
    private readonly IPresetRepository _presets;
    private readonly IDailyStatsRepository _dailyStats;
    private readonly FlashcardClock _clock;

    public FlashcardSharedBudget(
        ISettingsService settings,
        IDeckRepository decks,
        IPresetRepository presets,
        IDailyStatsRepository dailyStats,
        FlashcardClock clock)
    {
        _settings = settings;
        _decks = decks;
        _presets = presets;
        _dailyStats = dailyStats;
        _clock = clock;
    }

    /// <summary>What is left today, or null when the limit is off. <paramref name="appHour"/> is the study day hour, when there is one.</summary>
    public async Task<SharedRemaining?> RemainingAsync(SqliteConnection conn, int? appHour, CancellationToken cancellationToken)
    {
        if (!await _settings.GetAsync(EnabledKey, false).ConfigureAwait(false))
            return null;

        var newLimit = await ReadLimitAsync(NewPerDayKey, DefaultNewPerDay, MaxNewPerDay).ConfigureAwait(false);
        var reviewLimit = await ReadLimitAsync(ReviewsPerDayKey, DefaultReviewsPerDay, MaxReviewsPerDay).ConfigureAwait(false);

        var presets = new Dictionary<string, FlashcardPreset>(StringComparer.Ordinal);
        foreach (var preset in await _presets.ListAsync(conn, cancellationToken).ConfigureAwait(false))
            presets[preset.Id] = preset;

        var now = _clock.Now;
        var introduced = 0;
        var reviewed = 0;
        foreach (var header in await _decks.ListHeadersAsync(conn, cancellationToken).ConfigureAwait(false))
        {
            var hour = appHour ?? (presets.TryGetValue(header.PresetId, out var p) ? p : FlashcardPreset.CreateStandard(now)).DayStartHour;
            var stat = await _dailyStats.GetAsync(conn, header.Id, _clock.TodayKey(hour), cancellationToken).ConfigureAwait(false);
            introduced += stat.NewIntroduced;
            reviewed += stat.ReviewsDone;
        }

        return new SharedRemaining(Math.Max(0, newLimit - introduced), Math.Max(0, reviewLimit - reviewed));
    }

    private async Task<int> ReadLimitAsync(string key, int fallback, int max)
    {
        var stored = await _settings.GetAsync<string?>(key, null).ConfigureAwait(false);
        return int.TryParse(stored, NumberStyles.None, CultureInfo.InvariantCulture, out var value)
            ? Math.Min(value, max)
            : fallback;
    }
}
