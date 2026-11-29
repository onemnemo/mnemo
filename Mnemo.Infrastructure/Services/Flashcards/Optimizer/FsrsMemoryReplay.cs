using System;
using System.Collections.Generic;
using System.Linq;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards.Optimizer;

public static class FsrsMemoryReplay
{
    public static FsrsForwardModel.MemoryState? Replay(
        IReadOnlyList<FlashcardReviewLog> answers,
        double[] weights)
    {
        ArgumentNullException.ThrowIfNull(answers);
        ArgumentNullException.ThrowIfNull(weights);

        if (answers.Count == 0)
            return null;

        var ordered = answers.OrderBy(answer => answer.ReviewedAt).ToArray();
        var state = FsrsForwardModel.First(ordered[0].Grade, weights);
        for (var index = 1; index < ordered.Length; index++)
        {
            var elapsedDays = Math.Max(0d, (ordered[index].ReviewedAt - ordered[index - 1].ReviewedAt).TotalDays);
            state = FsrsForwardModel.Next(state, elapsedDays, ordered[index].Grade, weights);
        }

        return state;
    }

    public static FsrsForwardModel.MemoryState ReplayFrom(
        FsrsForwardModel.MemoryState state,
        DateTimeOffset previousReviewedAt,
        IReadOnlyList<FlashcardReviewLog> answers,
        double[] weights)
    {
        ArgumentNullException.ThrowIfNull(answers);
        ArgumentNullException.ThrowIfNull(weights);

        foreach (var answer in answers.OrderBy(answer => answer.ReviewedAt))
        {
            var elapsedDays = Math.Max(0d, (answer.ReviewedAt - previousReviewedAt).TotalDays);
            state = FsrsForwardModel.Next(state, elapsedDays, answer.Grade, weights);
            previousReviewedAt = answer.ReviewedAt;
        }

        return state;
    }
}
