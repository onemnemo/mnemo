using System;
using System.Collections.Generic;
using System.Threading;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards.Optimizer;

public sealed record FsrsFitResult(double[] Weights, double LossBefore, double LossAfter, int Evaluations);

/// <summary>Probes are projected into the parameter box so no vector gives a NaN memory state.</summary>
public static class FsrsWeightFitter
{
    /// <summary>Bounds how long a fit can run.</summary>
    public const int ScoredReviewBudget = 10_000;

    public const int MinimumScoredReviews = 400;

    private const int MaxEvaluations = 1_500;
    private const double StartStepFraction = 0.05d;
    private const double MinStepFraction = 0.0002d;
    private const double MinImprovement = 1e-9d;

    // Stops a certain answer scoring an infinite loss when the model is sure and wrong.
    private const double ProbabilityFloor = 1e-6d;

    /// <summary>Returns NaN when nothing is scored so callers must refuse an empty set first.</summary>
    public static double Loss(FsrsTrainingSet set, double[] weights)
    {
        ArgumentNullException.ThrowIfNull(set);
        ArgumentNullException.ThrowIfNull(weights);

        var total = 0d;
        var scored = 0;

        foreach (var chain in set.Chains)
        {
            var reviews = chain.Reviews;
            if (reviews.Length == 0)
                continue;

            var state = FsrsForwardModel.First(reviews[0].Grade, weights);
            for (var i = 1; i < reviews.Length; i++)
            {
                var review = reviews[i];
                if (review.Scored)
                {
                    var recalled = FsrsForwardModel.Retrievability(review.ElapsedDays, state.Stability, weights);
                    recalled = Math.Min(1d - ProbabilityFloor, Math.Max(ProbabilityFloor, recalled));
                    total += review.Grade == FlashcardReviewGrade.Again
                        ? -Math.Log(1d - recalled)
                        : -Math.Log(recalled);
                    scored++;
                }

                state = FsrsForwardModel.Next(state, review.ElapsedDays, review.Grade, weights);
            }
        }

        return scored == 0 ? double.NaN : total / scored;
    }

    /// <summary>The published defaults are tried as a second start. The result is never worse than the vector in use.</summary>
    public static FsrsFitResult Fit(FsrsTrainingSet set, IReadOnlyList<double> inUse, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(set);
        ArgumentNullException.ThrowIfNull(inUse);

        var current = FsrsWeightRules.Clip(inUse);
        var lossBefore = Loss(set, current);
        var evaluations = 1;

        var best = current;
        var bestLoss = lossBefore;

        var defaults = FsrsWeightRules.Defaults();
        var defaultsLoss = Loss(set, defaults);
        evaluations++;
        if (defaultsLoss < bestLoss - MinImprovement)
        {
            best = defaults;
            bestLoss = defaultsLoss;
        }

        var scale = new double[FsrsWeightRules.Fsrs6Count];
        var direction = new int[FsrsWeightRules.Fsrs6Count];
        for (var i = 0; i < scale.Length; i++)
        {
            scale[i] = FsrsWeightRules.UpperBound(i) - FsrsWeightRules.LowerBound(i);
            direction[i] = 1;
        }

        var fraction = StartStepFraction;
        while (fraction >= MinStepFraction && evaluations < MaxEvaluations)
        {
            var improved = false;

            for (var i = 0; i < FsrsWeightRules.Fsrs6Count && evaluations < MaxEvaluations; i++)
            {
                cancellationToken.ThrowIfCancellationRequested();

                for (var attempt = 0; attempt < 2; attempt++)
                {
                    var sign = attempt == 0 ? direction[i] : -direction[i];
                    var moved = Math.Min(
                        FsrsWeightRules.UpperBound(i),
                        Math.Max(FsrsWeightRules.LowerBound(i), best[i] + sign * fraction * scale[i]));
                    if (moved == best[i])
                        continue;

                    var trial = (double[])best.Clone();
                    trial[i] = moved;
                    var loss = Loss(set, trial);
                    evaluations++;

                    if (loss < bestLoss - MinImprovement)
                    {
                        best = trial;
                        bestLoss = loss;
                        direction[i] = sign;
                        improved = true;
                        break;
                    }
                }
            }

            if (!improved)
                fraction *= 0.5d;
        }

        return new FsrsFitResult(best, lossBefore, bestLoss, evaluations);
    }
}
