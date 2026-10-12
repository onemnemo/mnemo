namespace Mnemo.Core.Models.Flashcards;

/// <summary>Rows are append only. Scheduled reviews and imports write them. Cram and Test never do.</summary>
public sealed record FlashcardReviewLog(
    long Id,
    string CardId,
    string DeckId,
    string SessionId,
    FlashcardReviewGrade Grade,
    DateTimeOffset ReviewedAt,
    double ElapsedDays,
    double ScheduledDays,
    double? StabilityAfter,
    double? DifficultyAfter,
    // Weight optimization needs it. It cannot be recovered from the state after.
    FlashcardFsrsState? StateBefore,
    FlashcardFsrsState StateAfter,
    // Where the answer came from. Defaulted, so the only caller that has to say anything is the
    // one writing history it did not watch happen.
    FlashcardReviewOrigin Origin = FlashcardReviewOrigin.Studied,
    // The stable id of this review across devices. Null until the repository stamps it, so a
    // caller only sets it when the id has to be known before the row is written.
    string? Uid = null,
    // Settings row and zone the schedule was computed under; null where unknown.
    string? ParamsId = null,
    string? TzId = null,
    int? TzOffsetMinutes = null,
    // Where the card sat after this grade, so a replay can resume its step machine.
    int? StepIndexAfter = null,
    DateTimeOffset? DueAfter = null)
{
    public const long Unassigned = 0;
}
