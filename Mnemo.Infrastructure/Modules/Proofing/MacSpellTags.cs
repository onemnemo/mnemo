using System;
using System.Collections.Generic;
using System.Globalization;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>The pure parts of the macOS engine, kept apart so they run on every platform.</summary>
internal static class MacSpellTags
{
    /// <summary>
    /// The languages to publish, each as the specific culture tag Mnemo matches on, mapped to the name
    /// NSSpellChecker knows it by. <c>en</c> becomes <c>en-US</c> and <c>en_GB</c> becomes <c>en-GB</c>.
    /// Names that are not a culture are dropped. When two names give one tag, the one with a region wins.
    /// </summary>
    public static IReadOnlyDictionary<string, string> Published(IEnumerable<string> natives)
    {
        var published = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var native in natives)
        {
            if (Tag(native) is not { Length: > 0 } tag)
                continue;

            if (!published.TryGetValue(tag, out var existing) || (!HasRegion(existing) && HasRegion(native)))
                published[tag] = native;
        }

        return published;
    }

    /// <summary>The specific culture tag for a macOS language name, or null when it names no culture.</summary>
    public static string? Tag(string? native)
    {
        if (string.IsNullOrWhiteSpace(native))
            return null;

        try
        {
            // ICU on macOS and Linux makes up a culture for any well-formed tag, so only known ones count.
            var known = CultureInfo.GetCultureInfo(native.Trim().Replace('_', '-'), predefinedOnly: true);
            var name = CultureInfo.CreateSpecificCulture(known.Name).Name;
            return name.Length > 0 ? name : null;
        }
        catch (CultureNotFoundException)
        {
            return null;
        }
    }

    /// <summary>The guesses without blanks, repeats or the word itself, at most <paramref name="max"/>.</summary>
    public static IReadOnlyList<string> Suggestions(IEnumerable<string> guesses, string word, int max)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var kept = new List<string>();
        foreach (var guess in guesses)
        {
            if (kept.Count >= max)
                break;

            if (!string.IsNullOrWhiteSpace(guess) && !string.Equals(guess, word, StringComparison.Ordinal) && seen.Add(guess))
                kept.Add(guess);
        }

        return kept;
    }

    private static bool HasRegion(string native) => native.AsSpan().IndexOfAny('_', '-') >= 0;
}
