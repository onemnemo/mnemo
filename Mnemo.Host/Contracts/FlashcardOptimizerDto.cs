using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Host.Contracts;

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
/// <remarks>Both losses are null when there is too little history. They are only comparable within one response.</remarks>
public sealed record OptimizeWeightsDto(
    string Status,
    IReadOnlyList<double> CurrentWeights,
    IReadOnlyList<double> Weights,
    int ReviewsAvailable,
    int ReviewsUsed,
    int ReviewsScored,
    int MinimumReviews,
    double? LossBefore,
    double? LossAfter)
{
    public const string FittedStatus = "fitted";

    public const string NotEnoughReviewsStatus = "not-enough-reviews";

    public static OptimizeWeightsDto FromModel(FlashcardWeightOptimization model)
        => new(
            model.Status == FlashcardOptimizationStatus.Fitted ? FittedStatus : NotEnoughReviewsStatus,
            model.CurrentWeights,
            model.Weights,
            model.ReviewsAvailable,
            model.ReviewsUsed,
            model.ReviewsScored,
            model.MinimumReviews,
            Score(model.LossBefore),
            Score(model.LossAfter));

    // JSON has no NaN. The serializer refuses to write one rather than inventing a spelling.
    private static double? Score(double value) => double.IsFinite(value) ? value : null;
}

/// <summary>A null vector puts the preset back on the published defaults.</summary>
/// <remarks>Kept out of SavePresetDto because the settings dialog saves the whole preset on every edit.</remarks>
public sealed record SaveWeightsDto(IReadOnlyList<double>? Weights);
