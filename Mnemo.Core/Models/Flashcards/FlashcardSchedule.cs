namespace Mnemo.Core.Models.Flashcards;

/// <summary>Stored one to one with the card content. It holds only FSRS fields.</summary>
public sealed record FlashcardSchedule(
    string CardId,
    DateTimeOffset DueDate,
    double? Stability,
    double? Difficulty,
    int Reps,
    int Lapses,
    FlashcardFsrsState FsrsState,
    int LearningStepIndex,
    DateTimeOffset? LastReviewedAt,
    DateTimeOffset? BuriedUntil = null,
    // The review that last moved this schedule. Null means unchanged and not cleared because a write that is not a
    // review keeps the stored value.
    string? LastReviewUid = null)
{
    public static FlashcardSchedule NewFor(string cardId, DateTimeOffset now) =>
        new(cardId, now, null, null, 0, 0, FlashcardFsrsState.New, 0, null);

    public bool IsBuriedAt(DateTimeOffset instant) => BuriedUntil is { } until && until > instant;
}
