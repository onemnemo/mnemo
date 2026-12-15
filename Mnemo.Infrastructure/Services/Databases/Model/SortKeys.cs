using System.Numerics;

namespace Mnemo.Infrastructure.Services.Databases.Model;

/// <summary>
/// Sort keys place rows in a database. A key is a non-empty string over <c>0-9a-z</c> that does not end in <c>0</c>
/// and is compared ordinally. Read as a base-36 fraction the ordinal order is numeric order. A key can therefore
/// always be made between two others.
/// </summary>
public static class SortKeys
{
    private const string Alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
    private const int Radix = 36;
    private const int JitterLength = 2;

    // Short enough to keep keys small. Long enough that a run of appends counts through one fixed width instead of
    // growing a character every few inserts.
    private const int MinimumCoreLength = 3;

    // A core is only used while at least this many are free between the neighbours. Waiting until none is left would
    // send every run of inserts at one spot to the next length with only a few dozen slots. The key would then grow
    // every few dozen inserts. Moving on early leaves over a thousand.
    private static readonly BigInteger MinimumRoom = Radix;

    /// <summary>True when <paramref name="key"/> is a well-formed sort key.</summary>
    public static bool IsValid(string? key)
    {
        if (string.IsNullOrEmpty(key) || key[^1] == '0')
            return false;

        foreach (var c in key)
        {
            if (c is not ((>= '0' and <= '9') or (>= 'a' and <= 'z')))
                return false;
        }

        return true;
    }

    /// <summary>
    /// A key strictly between <paramref name="before"/> and <paramref name="after"/>. Either may be null for the
    /// start or end of the list. Throws when a neighbour is not a valid key or when <paramref name="before"/> does not
    /// sort before <paramref name="after"/>.
    /// <para>
    /// The result is a fixed-width core followed by two random characters from <c>1-z</c>, so two devices inserting
    /// at the same spot get different keys. The core is the shortest string of at least three characters that leaves
    /// room for those two characters below <paramref name="after"/> and still has a few dozen free cores between the
    /// neighbours. When both neighbours exist it sits next to the longer one because that was made most recently.
    /// Repeated inserts at one spot then count through a range instead of halving it. It takes the middle when the
    /// neighbours are equally long or absent. Appending or prepending a thousand keys stays at five characters. A
    /// thousand inserts at one spot add about one character.
    /// </para>
    /// </summary>
    public static string Between(string? before, string? after) => Between(before, after, Random.Shared);

    /// <summary>
    /// Like <see cref="Between(string?, string?)"/> with the random characters drawn from <paramref name="random"/>
    /// so a test can repeat a result.
    /// </summary>
    public static string Between(string? before, string? after, Random random)
    {
        ArgumentNullException.ThrowIfNull(random);
        if (before is not null && !IsValid(before))
            throw new ArgumentException("Not a valid sort key.", nameof(before));
        if (after is not null && !IsValid(after))
            throw new ArgumentException("Not a valid sort key.", nameof(after));
        if (before is not null && after is not null && string.CompareOrdinal(before, after) >= 0)
            throw new ArgumentException("The key before must sort before the key after.", nameof(before));

        var low = before is null ? BigInteger.Zero : Parse(before);
        var high = after is null ? BigInteger.One : Parse(after);
        var lowLength = before?.Length ?? 0;
        var highLength = after?.Length ?? 0;

        for (var length = MinimumCoreLength; ; length++)
        {
            var unit = BigInteger.Pow(Radix, length);
            var first = before is null ? BigInteger.Zero : CeilingAt(low, lowLength, length);
            var last = (after is null ? unit : FloorAt(high, highLength, length)) - 1;
            if (last - first + 1 < MinimumRoom)
                continue;

            var chosen = (before, after) switch
            {
                (null, null) => (first + last) / 2,
                (_, null) => first,
                (null, _) => last,
                _ when lowLength > highLength => first,
                _ when highLength > lowLength => last,
                _ => (first + last) / 2,
            };

            return Digits(chosen, length) + Jitter(random);
        }
    }

    private static BigInteger Parse(string key)
    {
        var value = BigInteger.Zero;
        foreach (var c in key)
            value = value * Radix + Alphabet.IndexOf(c);
        return value;
    }

    // Smallest whole number of units of 36^-length that is not below the key.
    private static BigInteger CeilingAt(BigInteger value, int valueLength, int length)
    {
        if (length >= valueLength)
            return value * BigInteger.Pow(Radix, length - valueLength);

        var divisor = BigInteger.Pow(Radix, valueLength - length);
        var quotient = BigInteger.DivRem(value, divisor, out var remainder);
        return remainder.IsZero ? quotient : quotient + 1;
    }

    // Largest whole number of units of 36^-length that is not above the key.
    private static BigInteger FloorAt(BigInteger value, int valueLength, int length) =>
        length >= valueLength
            ? value * BigInteger.Pow(Radix, length - valueLength)
            : value / BigInteger.Pow(Radix, valueLength - length);

    private static string Digits(BigInteger value, int length)
    {
        var chars = new char[length];
        for (var i = length - 1; i >= 0; i--)
        {
            chars[i] = Alphabet[(int)(value % Radix)];
            value /= Radix;
        }

        return new string(chars);
    }

    private static string Jitter(Random random)
    {
        Span<char> chars = stackalloc char[JitterLength];
        for (var i = 0; i < JitterLength; i++)
            chars[i] = Alphabet[random.Next(1, Radix)];
        return new string(chars);
    }
}
