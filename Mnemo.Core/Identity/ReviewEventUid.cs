using System;
using System.Globalization;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Core.Identity;

/// <summary>
/// Derives the stable id of a reset or due date change. <see cref="ReviewUid"/> does the same for an answer.
/// </summary>
public static class ReviewEventUid
{
    /// <summary>
    /// The hash covers <c>event\n{cardId}\n{utcTicks}\n{kind}</c>. That text must never change because every stored
    /// id would change with it.
    /// </summary>
    public static string For(string cardId, DateTimeOffset at, FlashcardReviewEventKind kind)
    {
        ArgumentNullException.ThrowIfNull(cardId);

        return TimeSortedUid.From(
            string.Create(CultureInfo.InvariantCulture, $"event\n{cardId}\n{at.UtcTicks}\n{(int)kind}"),
            at);
    }
}
