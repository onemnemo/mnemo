using System.Collections.Generic;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards.Optimizer;

/// <summary>An Again inside a learning step would add a loss no parameter can reduce.</summary>
public readonly record struct FsrsTrainingReview(double ElapsedDays, FlashcardReviewGrade Grade, bool Scored);

/// <summary>A card reset to New starts a second chain because its memory state starts over.</summary>
public sealed record FsrsTrainingChain(string CardId, FsrsTrainingReview[] Reviews);

/// <param name="Chains">Chains are in a fixed order so a fit is reproducible.</param>
public sealed record FsrsTrainingSet(
    IReadOnlyList<FsrsTrainingChain> Chains,
    int ReviewsAvailable,
    int ReviewsUsed,
    int ReviewsScored);
