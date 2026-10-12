using System;
using System.Globalization;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Core.Identity;

/// <summary>Derives the stable id of one reset or due date change, as <see cref="ReviewUid"/> does for an answer.</summary>
public static class ReviewEventUid
{
    /// <summary>The hash covers <c>event\n{cardId}\n{utcTicks}\n{kind}</c>. That text is frozen: changing it renames every stored id.</summary>
    public static string For(string cardId, DateTimeOffset at, FlashcardReviewEventKind kind)
    {
        ArgumentNullException.ThrowIfNull(cardId);

        return TimeSortedUid.From(
            string.Create(CultureInfo.InvariantCulture, $"event\n{cardId}\n{at.UtcTicks}\n{(int)kind}"),
            at);
    }
}
