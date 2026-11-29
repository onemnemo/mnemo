namespace Mnemo.Core.Models.Flashcards;

/// <param name="LastReviewedAt">Used so the first review measures the right elapsed time.</param>
public sealed record FlashcardImportedSchedule(
    DateTimeOffset DueDate,
    double? Stability,
    double? Difficulty,
    int Reps,
    int Lapses,
    FlashcardFsrsState FsrsState,
    DateTimeOffset? LastReviewedAt)
{
    public FlashcardSchedule ToSchedule(string cardId) =>
        new(cardId, DueDate, Stability, Difficulty, Reps, Lapses, FsrsState, 0, LastReviewedAt);
}
