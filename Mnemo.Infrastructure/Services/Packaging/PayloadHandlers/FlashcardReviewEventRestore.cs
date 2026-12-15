using System;
using System.Collections.Generic;
using System.Linq;
using Mnemo.Core.Identity;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards;

namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

/// <summary>Turns a package's event rows into events worth storing.</summary>
internal static class FlashcardReviewEventRestore
{
    internal const int MaxIdLength = 128;
    private const int MaxCount = 1_000_000;

    /// <summary>The most events one restore reads. Any more are ignored.</summary>
    internal const int MaxEvents = 200_000;
    private const int MaxSteps = 64;
    private const double MaxMemory = 1_000_000d;

    /// <summary>
    /// The event for a row. Null when its kind is unknown, a value is out of bounds or its deck was not restored.
    /// </summary>
    internal static FlashcardReviewEvent? TryConvert(
        ReviewEventSnapshotDto row,
        IReadOnlyDictionary<string, string> deckMap,
        IReadOnlyDictionary<string, string> cardMap,
        ISet<string> usableParams)
    {
        if (row.Id < 0
            || row.DeckId is null
            || row.CardId is null
            || !deckMap.TryGetValue(row.DeckId, out var deckId)
            || !Enum.IsDefined((FlashcardReviewEventKind)row.Kind)
            || !IdFits(row.CardId)
            || row.Before is not { } before || !ImageFits(before)
            || row.After is not { } after || !ImageFits(after))
        {
            return null;
        }

        var kind = (FlashcardReviewEventKind)row.Kind;
        var cardId = cardMap.TryGetValue(row.CardId, out var mapped) ? mapped : row.CardId;
        var uid = row.Uid is not null && IsUid(row.Uid) && string.Equals(cardId, row.CardId, StringComparison.Ordinal)
            ? row.Uid
            : ReviewEventUid.For(cardId, row.At, kind);
        var sessionId = row.SessionId is { Length: > 0 and <= MaxIdLength } session
            ? session
            : FlashcardReviewEvent.SessionPrefix + "restored";

        return new FlashcardReviewEvent(
            Id: row.Id,
            CardId: cardId,
            DeckId: deckId,
            SessionId: sessionId,
            Kind: kind,
            At: row.At,
            Before: ToImage(before),
            After: ToImage(after),
            Uid: uid,
            ParamsId: row.ParamsId is { } named && usableParams.Contains(named) ? named : null,
            TzId: row.TzId is { Length: > 0 and <= FlashcardSchedulingParams.MaxZoneIdLength } zone ? zone : null,
            TzOffsetMinutes: row.TzOffsetMinutes is { } offset && Math.Abs(offset) <= FlashcardSchedulingParams.MaxOffsetMinutes ? offset : null);
    }

    /// <summary>The rows a restore will look at.</summary>
    internal static IEnumerable<ReviewEventSnapshotDto> Bounded(IReadOnlyList<ReviewEventSnapshotDto> rows) =>
        rows.Count <= MaxEvents ? rows : rows.Take(MaxEvents);

    private static bool IdFits(string id) => id.Length is > 0 and <= MaxIdLength;

    private static bool IsUid(string uid)
    {
        if (uid.Length != 32)
            return false;
        foreach (var c in uid)
        {
            if (c is not ((>= '0' and <= '9') or (>= 'a' and <= 'f')))
                return false;
        }

        return true;
    }

    private static bool ImageFits(ScheduleImageSnapshotDto image) =>
        Enum.IsDefined((FlashcardFsrsState)image.State)
        && image.Reps is >= 0 and <= MaxCount
        && image.Lapses is >= 0 and <= MaxCount
        && image.LearningStepIndex is >= 0 and <= MaxSteps
        && MemoryFits(image.Stability)
        && MemoryFits(image.Difficulty);

    private static bool MemoryFits(double? value) => value is null || (double.IsFinite(value.Value) && value.Value is >= 0d and <= MaxMemory);

    private static FlashcardScheduleImage ToImage(ScheduleImageSnapshotDto image) => new(
        (FlashcardFsrsState)image.State, image.DueDate, image.Stability, image.Difficulty,
        image.Reps, image.Lapses, image.LearningStepIndex, image.LastReviewedAt, image.BuriedUntil);
}
