namespace Mnemo.Core.Models.Flashcards;

public sealed record FlashcardTestSummary(
    bool HasAttempts,
    double LatestScorePct,
    double? PreviousScorePct,
    double BestScorePct,
    int AttemptCount,
    FlashcardTestAttempt? Latest)
{
    public static FlashcardTestSummary None { get; } = new(false, 0, null, 0, 0, null);

    public double? DeltaVsPrevious => PreviousScorePct is { } prev ? LatestScorePct - prev : null;
}
