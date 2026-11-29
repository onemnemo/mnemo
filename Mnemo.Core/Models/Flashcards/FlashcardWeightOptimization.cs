namespace Mnemo.Core.Models.Flashcards;

/// <summary>How a request to fit FSRS weights ended.</summary>
public enum FlashcardOptimizationStatus
{
    Fitted = 0,

    NotEnoughReviews = 1
}

/// <param name="Weights">The fitted vector. The current one is kept when nothing scored better.</param>
public sealed record FlashcardWeightOptimization(
    FlashcardOptimizationStatus Status,
    IReadOnlyList<double> CurrentWeights,
    IReadOnlyList<double> Weights,
    int ReviewsAvailable,
    int ReviewsUsed,
    int ReviewsScored,
    int MinimumReviews,
    double LossBefore,
    double LossAfter);
