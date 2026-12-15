using System;
using System.Globalization;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Core.Identity;

/// <summary>
/// Derives the stable id of a flashcard review from its content. The same history gets the same ids on every machine.
/// A copy of a card under a new id gets new ones.
/// </summary>
public static class ReviewUid
{
    /// <summary>
    /// The id as 32 lowercase hex characters in UUIDv7 layout. The first 48 bits are the unix milliseconds of the
    /// review. After the version and variant bits the rest comes from SHA-256 over the UTF-8 text
    /// <c>{cardId}\n{utcTicks}\n{grade}\n{origin}</c> with plain decimal numbers. That text must never change because
    /// every stored id would change with it.
    /// </summary>
    public static string For(string cardId, DateTimeOffset reviewedAt, FlashcardReviewGrade grade, FlashcardReviewOrigin origin)
    {
        ArgumentNullException.ThrowIfNull(cardId);

        return TimeSortedUid.From(
            string.Create(CultureInfo.InvariantCulture, $"{cardId}\n{reviewedAt.UtcTicks}\n{(int)grade}\n{(int)origin}"),
            reviewedAt);
    }
}
