using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Mnemo.Core.Models.Statistics;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Statistics;

/// <summary>Failures are logged and ignored so a statistics outage never aborts a save.</summary>
public static class StatisticsRecorder
{
    /// <summary>Writes nothing to the Memory bucket so off-schedule practice cannot change the FSRS model.</summary>
    public static async Task RecordFlashcardActivityAsync(
        IStatisticsManager stats,
        ILoggerService logger,
        IStudyDayService studyDay,
        string deckId,
        string? deckName,
        string mode,
        int cardsReviewed,
        int minutes,
        DateTimeOffset completedAt)
    {
        if (stats == null || studyDay == null || cardsReviewed <= 0 || string.IsNullOrEmpty(deckId))
            return;

        try
        {
            var ns = StatisticsNamespaces.Flashcards;

            // Filed under the study day so an evening past midnight counts as one day. Older rows are keyed by UTC date and are left as they are.
            var day = await studyDay.DayOfAsync(completedAt).ConfigureAwait(false);
            var dayKey = IStudyDayService.KeyOf(day);
            var safeMinutes = Math.Max(1, minutes);

            // The StudyGoals, UsageSummary and FlashcardStats widgets read these counters.
            var existingDaily = (await stats.GetAsync(ns, FlashcardStatKinds.DailySummary, dayKey).ConfigureAwait(false)).Value;
            await stats.UpsertAsync(new StatisticsRecordWrite
            {
                Namespace = ns,
                Kind = FlashcardStatKinds.DailySummary,
                Key = dayKey,
                SourceModule = ns,
                Fields = new Dictionary<string, StatValue>(StringComparer.Ordinal)
                {
                    ["cards_reviewed"] = StatValue.FromInt(GetIntField(existingDaily, "cards_reviewed") + cardsReviewed),
                    ["minutes_studied"] = StatValue.FromInt(GetIntField(existingDaily, "minutes_studied") + safeMinutes),
                    ["sessions_completed"] = StatValue.FromInt(GetIntField(existingDaily, "sessions_completed") + 1),
                    ["last_deck_id"] = StatValue.FromString(deckId),
                    ["last_mode"] = StatValue.FromString(mode)
                }
            }).ConfigureAwait(false);

            // The RecentDecks widget reads last_practiced and total_reviewed.
            var deckKey = $"deck:{deckId}";
            var existingDeck = (await stats.GetAsync(ns, FlashcardStatKinds.DeckSummary, deckKey).ConfigureAwait(false)).Value;
            var deckFields = new Dictionary<string, StatValue>(StringComparer.Ordinal)
            {
                ["total_reviewed"] = StatValue.FromInt(GetIntField(existingDeck, "total_reviewed") + cardsReviewed),
                ["last_practiced"] = StatValue.FromDateTime(completedAt)
            };
            if (!string.IsNullOrEmpty(deckName))
                deckFields["deck_name"] = StatValue.FromString(deckName);
            await stats.UpsertAsync(new StatisticsRecordWrite
            {
                Namespace = ns,
                Kind = FlashcardStatKinds.DeckSummary,
                Key = deckKey,
                SourceModule = ns,
                Fields = deckFields
            }).ConfigureAwait(false);

            // The FlashcardStats widget and the topbar read these totals.
            var totals = (await stats.GetAsync(ns, FlashcardStatKinds.LifetimeTotals, "all").ConfigureAwait(false)).Value;
            var streak = ComputeUpdatedStreak(totals, day);
            await stats.UpsertAsync(new StatisticsRecordWrite
            {
                Namespace = ns,
                Kind = FlashcardStatKinds.LifetimeTotals,
                Key = "all",
                SourceModule = ns,
                Fields = new Dictionary<string, StatValue>(StringComparer.Ordinal)
                {
                    ["total_cards_practiced"] = StatValue.FromInt(GetIntField(totals, "total_cards_practiced") + cardsReviewed),
                    ["total_sessions"] = StatValue.FromInt(GetIntField(totals, "total_sessions") + 1),
                    ["current_streak_days"] = StatValue.FromInt(streak),
                    ["longest_streak_days"] = StatValue.FromInt(Math.Max(streak, GetIntField(totals, "longest_streak_days"))),
                    [LastPracticedDayField] = StatValue.FromDateTime(new DateTimeOffset(day, TimeOnly.MinValue, TimeSpan.Zero))
                }
            }).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            logger?.Error("Statistics", "Recording flashcard activity failed; ignoring.", ex);
        }
    }

    private static long GetIntField(StatisticsRecord? record, string field)
    {
        if (record == null) return 0L;
        return record.Fields.TryGetValue(field, out var v) && v.Type == StatValueType.Integer ? v.AsInt() : 0L;
    }

    private const string LastPracticedDayField = "last_practiced_day";

    /// <summary>Still read so a streak that crosses the change does not restart.</summary>
    private const string LegacyLastPracticedDayField = "last_practiced_utc_day";

    /// <summary>Days are study days so an evening session past midnight does not break a streak.</summary>
    private static int ComputeUpdatedStreak(StatisticsRecord? totals, DateOnly today)
    {
        var lastDay = ReadDay(totals, LastPracticedDayField) ?? ReadDay(totals, LegacyLastPracticedDayField);

        var current = (int)GetIntField(totals, "current_streak_days");
        if (lastDay == null || current <= 0)
            return 1;
        if (lastDay.Value == today)
            return Math.Max(current, 1);
        if (lastDay.Value == today.AddDays(-1))
            return current + 1;
        return 1;
    }

    private static DateOnly? ReadDay(StatisticsRecord? record, string field)
    {
        if (record == null || !record.Fields.TryGetValue(field, out var value) || value.Type != StatValueType.DateTime)
            return null;
        return DateOnly.FromDateTime(value.AsDateTime().UtcDateTime);
    }

    /// <summary>Uses the study day so every day-keyed kind shares one day boundary.</summary>
    public static async Task IncrementDailyCounterAsync(
        IStatisticsManager stats,
        ILoggerService logger,
        IStudyDayService studyDay,
        string ns,
        string kind,
        string fieldName,
        long delta = 1)
    {
        if (stats == null || studyDay == null) return;
        try
        {
            var dayKey = await studyDay.TodayKeyAsync().ConfigureAwait(false);
            await stats.IncrementAsync(ns, kind, dayKey, fieldName, delta, ns).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            logger?.Error("Statistics", $"Incrementing {ns}/{kind}/{fieldName} failed.", ex);
        }
    }

    public static async Task RecordAppLaunchAsync(IStatisticsManager stats, ILoggerService logger)
    {
        await IncrementLifetimeAsync(
            stats,
            logger,
            StatisticsNamespaces.App,
            AppStatKinds.LifetimeTotals,
            "app_launch_count").ConfigureAwait(false);
    }

    public static Task IncrementTotalXpAsync(IStatisticsManager stats, ILoggerService logger, long delta)
        => IncrementLifetimeAsync(stats, logger, StatisticsNamespaces.App, AppStatKinds.LifetimeTotals, "total_xp", delta);

    public static async Task IncrementLifetimeAsync(
        IStatisticsManager stats,
        ILoggerService logger,
        string ns,
        string kind,
        string fieldName,
        long delta = 1)
    {
        if (stats == null) return;
        try
        {
            await stats.IncrementAsync(ns, kind, "all", fieldName, delta, ns).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            logger?.Error("Statistics", $"Incrementing lifetime {ns}/{kind}/{fieldName} failed.", ex);
        }
    }

}
