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
    // Only imports need to set this.
    FlashcardReviewOrigin Origin = FlashcardReviewOrigin.Studied)
{
    public const long Unassigned = 0;
}
