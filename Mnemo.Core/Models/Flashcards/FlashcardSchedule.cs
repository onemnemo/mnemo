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
    DateTimeOffset? BuriedUntil = null)
{
    public static FlashcardSchedule NewFor(string cardId, DateTimeOffset now) =>
        new(cardId, now, null, null, 0, 0, FlashcardFsrsState.New, 0, null);

    public bool IsBuriedAt(DateTimeOffset instant) => BuriedUntil is { } until && until > instant;
}
