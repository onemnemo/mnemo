using System;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards;

/// <summary>
/// Applies a preset's daily caps to raw due counts, and the shared limit across decks when it is on.
/// New cards beyond the day's remaining new budget are not introduced. Mature (Due) reviews are
/// bounded by the remaining review budget. Learning cards are never capped. They must be finished
/// once started.
/// </summary>
internal static class FlashcardDueCalculator
{
    public static FlashcardDueCounts Cap(
        FlashcardDueCounts raw, FlashcardPreset preset, FlashcardDailyStat today, SharedRemaining? shared = null)
    {
        var newShown = Math.Min(raw.New, NewBudget(preset, today, shared));
        var dueShown = Math.Min(raw.Due, ReviewBudget(preset, today, shared));

        return new FlashcardDueCounts(newShown, raw.Learning, dueShown);
    }

    /// <summary>The deck's own remaining new cards for the day, held down by the shared limit when there is one.</summary>
    public static int NewBudget(FlashcardPreset preset, FlashcardDailyStat today, SharedRemaining? shared) =>
        Math.Min(Math.Max(0, preset.NewPerDay - today.NewIntroduced), shared?.New ?? int.MaxValue);

    /// <summary>The deck's own remaining reviews for the day, held down by the shared limit when there is one.</summary>
    public static int ReviewBudget(FlashcardPreset preset, FlashcardDailyStat today, SharedRemaining? shared) =>
        Math.Min(Math.Max(0, preset.MaxReviewsPerDay - today.ReviewsDone), shared?.Reviews ?? int.MaxValue);
}
