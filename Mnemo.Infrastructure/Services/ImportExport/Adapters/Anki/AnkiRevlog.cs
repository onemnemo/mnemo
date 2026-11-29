using System;
using System.Collections.Generic;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.ImportExport.Adapters.Anki;

/// <summary>A positive interval counts whole days and a negative one counts seconds. Factor is in permille and zero means the app never set one.</summary>
internal sealed record AnkiRevlogRow(
    long Id,
    long CardId,
    int Ease,
    int Interval,
    int LastInterval,
    int Factor,
    int Type);

internal static class AnkiRevlog
{
    public const int TypeLearn = 0;

    public const int TypeReview = 1;

    public const int TypeRelearn = 2;

    public const int TypeFiltered = 3;

    public const int TypeManual = 4;

    /// <summary>Anki's default ease factor is stored in permille.</summary>
    private const int DefaultFactor = 2500;

    private const int SecondsPerDay = 86400;

    /// <summary>Rows with no button press are left out since reading one as an answer would invent a grade. Filtered deck answers are left out too since this app does not record that practice.</summary>
    public static bool IsAnswer(AnkiRevlogRow row) =>
        row is not null
        && row.Id > 0
        && row.Ease is >= 1 and <= 4
        && row.Type is TypeLearn or TypeReview or TypeRelearn;

    public static bool IsReset(AnkiRevlogRow row) =>
        row is not null && row.Type == TypeManual && row.Factor == 0;

    /// <summary>Anki writes no ease factor on a filtered answer that left the schedule alone.</summary>
    public static bool IsCramming(AnkiRevlogRow row) =>
        row is not null && row.Type == TypeFiltered && row.Factor == 0;

    /// <summary>Counts filtered deck answers that rescheduled the card too, since Anki replays them when it derives memory.</summary>
    public static bool MovesMemory(AnkiRevlogRow row) =>
        IsAnswer(row)
        || (row is not null
            && row.Id > 0
            && row.Ease is >= 1 and <= 4
            && row.Type == TypeFiltered
            && !IsCramming(row));

    /// <summary>A zero factor reads as the default. Anki pins difficulty at the ceiling when it reads zero literally.</summary>
    public static double EaseFactor(int factor) =>
        (factor > 0 ? factor : DefaultFactor) / 1000d;

    /// <summary>An answer of a day or more ends in review and a shorter one ends in learning or relearning.</summary>
    public static IReadOnlyList<FlashcardReviewLog> ToReviewLogs(
        string cardId, string deckId, string sessionId, IEnumerable<AnkiRevlogRow> rows) =>
        ToReviewLogs(cardId, deckId, sessionId, rows, IsAnswer);

    /// <summary>The stored history keeps IsAnswer rows. Memory replay keeps MovesMemory rows.</summary>
    public static IReadOnlyList<FlashcardReviewLog> ToReviewLogs(
        string cardId,
        string deckId,
        string sessionId,
        IEnumerable<AnkiRevlogRow> rows,
        Func<AnkiRevlogRow, bool> keep)
    {
        ArgumentNullException.ThrowIfNull(rows);
        ArgumentNullException.ThrowIfNull(keep);

        var answers = new List<AnkiRevlogRow>();
        foreach (var row in rows)
        {
            if (keep(row))
                answers.Add(row);
        }

        if (answers.Count == 0)
            return Array.Empty<FlashcardReviewLog>();

        answers.Sort(static (a, b) => a.Id.CompareTo(b.Id));

        var logs = new List<FlashcardReviewLog>(answers.Count);
        var state = FlashcardFsrsState.New;
        foreach (var row in answers)
        {
            var scheduledDays = ToDays(row.Interval);
            var after = scheduledDays >= 1d
                ? FlashcardFsrsState.Review
                : row.Type == TypeLearn ? FlashcardFsrsState.Learning : FlashcardFsrsState.Relearning;

            logs.Add(new FlashcardReviewLog(
                FlashcardReviewLog.Unassigned,
                cardId,
                deckId,
                sessionId,
                (FlashcardReviewGrade)row.Ease,
                DateTimeOffset.FromUnixTimeMilliseconds(row.Id),
                ToDays(row.LastInterval),
                scheduledDays,
                StabilityAfter: null,
                DifficultyAfter: null,
                state,
                after,
                FlashcardReviewOrigin.Imported));

            state = after;
        }

        return logs;
    }

    /// <summary>The key is the answer instant in milliseconds unless something already holds that key.</summary>
    public static AnkiRevlogRow FromReviewLog(FlashcardReviewLog log, long id)
    {
        ArgumentNullException.ThrowIfNull(log);

        // The queue is the start state. A row written before that was recorded falls back to the end state.
        var queue = (log.StateBefore ?? log.StateAfter) switch
        {
            FlashcardFsrsState.New or FlashcardFsrsState.Learning => TypeLearn,
            FlashcardFsrsState.Relearning => TypeRelearn,
            _ => TypeReview,
        };

        return new AnkiRevlogRow(
            id,
            CardId: 0,
            Ease: (int)log.Grade,
            Interval: FromDays(log.ScheduledDays),
            LastInterval: FromDays(log.ElapsedDays),
            Factor: ExportFactor,
            Type: queue);
    }

    /// <summary>FSRS keeps no ease factor. Export writes the default a new card starts on.</summary>
    public static int ExportFactor => DefaultFactor;

    internal static double ToDays(int raw) =>
        raw >= 0 ? raw : Math.Max(0d, -(double)raw / SecondsPerDay);

    private static int FromDays(double days)
    {
        if (days >= 1d)
            return (int)Math.Round(days, MidpointRounding.AwayFromZero);
        if (days <= 0d)
            return 0;
        return -(int)Math.Round(days * SecondsPerDay, MidpointRounding.AwayFromZero);
    }
}
