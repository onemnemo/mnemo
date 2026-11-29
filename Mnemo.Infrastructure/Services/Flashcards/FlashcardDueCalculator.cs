using System;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards;

/// <summary>Learning cards are never capped because they must be finished once started.</summary>
internal static class FlashcardDueCalculator
{
    public static FlashcardDueCounts Cap(
        FlashcardDueCounts raw, FlashcardPreset preset, FlashcardDailyStat today, SharedRemaining? shared = null)
    {
        var newShown = Math.Min(raw.New, NewBudget(preset, today, shared));
        var dueShown = Math.Min(raw.Due, ReviewBudget(preset, today, shared));

        return new FlashcardDueCounts(newShown, raw.Learning, dueShown);
    }

    public static int NewBudget(FlashcardPreset preset, FlashcardDailyStat today, SharedRemaining? shared) =>
        Math.Min(Math.Max(0, preset.NewPerDay - today.NewIntroduced), shared?.New ?? int.MaxValue);

    public static int ReviewBudget(FlashcardPreset preset, FlashcardDailyStat today, SharedRemaining? shared) =>
        Math.Min(Math.Max(0, preset.MaxReviewsPerDay - today.ReviewsDone), shared?.Reviews ?? int.MaxValue);
}
