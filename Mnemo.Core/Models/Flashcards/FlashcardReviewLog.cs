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
    // Where the answer came from. Only code that writes imported history has to set it.
    FlashcardReviewOrigin Origin = FlashcardReviewOrigin.Studied,
    // The stable id of this review across devices. The repository sets it when it is null. A caller only sets it when
    // it needs the id before the row is written.
    string? Uid = null,
    // The settings row and zone the schedule was computed with. Null when unknown.
    string? ParamsId = null,
    string? TzId = null,
    int? TzOffsetMinutes = null,
    // The learning step of the card after this grade. A replay goes on from it.
    int? StepIndexAfter = null,
    DateTimeOffset? DueAfter = null)
{
    public const long Unassigned = 0;
}
