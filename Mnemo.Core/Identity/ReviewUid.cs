using System;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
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

        var canonical = string.Create(CultureInfo.InvariantCulture,
            $"{cardId}\n{reviewedAt.UtcTicks}\n{(int)grade}\n{(int)origin}");
        Span<byte> hash = stackalloc byte[SHA256.HashSizeInBytes];
        SHA256.HashData(Encoding.UTF8.GetBytes(canonical), hash);

        Span<byte> bytes = stackalloc byte[16];
        var millis = (ulong)reviewedAt.ToUnixTimeMilliseconds() & 0xFFFF_FFFF_FFFFUL;
        for (var i = 0; i < 6; i++)
            bytes[i] = (byte)(millis >> (8 * (5 - i)));

        bytes[6] = (byte)(0x70 | (hash[0] & 0x0F));
        bytes[7] = hash[1];
        bytes[8] = (byte)(0x80 | (hash[2] & 0x3F));
        hash[3..10].CopyTo(bytes[9..]);

        return Convert.ToHexStringLower(bytes);
    }
}
