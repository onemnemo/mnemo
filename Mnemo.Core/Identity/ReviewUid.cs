using System;
using System.Globalization;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Core.Identity;

/// <summary>
/// Derives the stable id of one flashcard review from what the review is, so the same history
/// gets the same id on every machine and a copy of a card under a new id gets new ones.
/// </summary>
public static class ReviewUid
{
    /// <summary>
    /// The id as 32 lowercase hex characters in UUIDv7 layout. The first 48 bits are the review's
    /// unix milliseconds, then the version and variant bits, and the rest comes from SHA-256 over
    /// the UTF-8 text <c>{cardId}\n{utcTicks}\n{grade}\n{origin}</c>, with the numbers in invariant
    /// decimal. That text is frozen: changing it renames every stored id.
    /// </summary>
    public static string For(string cardId, DateTimeOffset reviewedAt, FlashcardReviewGrade grade, FlashcardReviewOrigin origin)
    {
        ArgumentNullException.ThrowIfNull(cardId);

        return TimeSortedUid.From(
            string.Create(CultureInfo.InvariantCulture, $"{cardId}\n{reviewedAt.UtcTicks}\n{(int)grade}\n{(int)origin}"),
            reviewedAt);
    }
}
