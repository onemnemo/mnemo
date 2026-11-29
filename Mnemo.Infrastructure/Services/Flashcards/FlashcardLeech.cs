using System;
using System.Collections.Generic;
using System.Linq;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards;

/// <summary>Past the preset threshold the scheduler stops shortening and hands the card back to its author.</summary>
internal static class FlashcardLeech
{
    /// <summary>Fires on the threshold lapse and every half threshold after it. A card forgotten again is raised again.</summary>
    public static FlashcardLeechAction? Evaluate(FlashcardSchedule before, FlashcardSchedule after, FlashcardPreset preset)
    {
        if (preset.LeechAction == FlashcardLeechAction.None)
            return null;

        // Only a grade that adds a lapse counts or the same card is raised on every answer past the line.
        if (after.Lapses <= before.Lapses)
            return null;

        var threshold = preset.LeechLapses;
        if (after.Lapses < threshold)
            return null;
        if ((after.Lapses - threshold) % Math.Max(1, threshold / 2) != 0)
            return null;

        return preset.LeechAction;
    }

    /// <summary>Undo lifts only the parts recorded as new so an earlier tag or suspension stays.</summary>
    public static (Flashcard Card, FlashcardLeechMark Mark)? Apply(Flashcard card, FlashcardLeechAction action, DateTimeOffset now)
    {
        if (action == FlashcardLeechAction.None)
            return null;

        var tagAdded = !HasTag(card.Tags);
        var suspended = action == FlashcardLeechAction.Suspend && card.State != FlashcardCardState.Suspended;
        if (!tagAdded && !suspended)
            return null;

        var marked = card with
        {
            Tags = tagAdded ? WithTag(card.Tags) : card.Tags,
            State = suspended ? FlashcardCardState.Suspended : card.State,
            UpdatedAt = now,
        };
        return (marked, new FlashcardLeechMark(tagAdded, suspended));
    }

    /// <summary>The modified time stays as it is.</summary>
    public static Flashcard Lift(Flashcard card, FlashcardLeechMark mark) =>
        card with
        {
            Tags = mark.TagAdded ? WithoutTag(card.Tags) : card.Tags,
            State = mark.Suspended && card.State == FlashcardCardState.Suspended ? FlashcardCardState.Active : card.State,
        };

    private static bool HasTag(IReadOnlyList<string> tags) =>
        tags.Contains(FlashcardPreset.LeechTag, StringComparer.OrdinalIgnoreCase);

    private static IReadOnlyList<string> WithTag(IReadOnlyList<string> tags)
    {
        var next = new List<string>(tags.Count + 1);
        next.AddRange(tags);
        next.Add(FlashcardPreset.LeechTag);
        return next;
    }

    private static IReadOnlyList<string> WithoutTag(IReadOnlyList<string> tags) =>
        tags.Where(t => !string.Equals(t, FlashcardPreset.LeechTag, StringComparison.OrdinalIgnoreCase)).ToArray();
}
