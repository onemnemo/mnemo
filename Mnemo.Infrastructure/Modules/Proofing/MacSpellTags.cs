using System;
using System.Collections.Generic;
using System.Globalization;

namespace Mnemo.Infrastructure.Modules.Proofing;

internal static class MacSpellTags
{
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

    public static string? Tag(string? native)
    {
        if (string.IsNullOrWhiteSpace(native))
            return null;

        try
        {
            // ICU invents a culture for any well-formed tag so only predefined cultures count.
            var known = CultureInfo.GetCultureInfo(native.Trim().Replace('_', '-'), predefinedOnly: true);
            var name = CultureInfo.CreateSpecificCulture(known.Name).Name;
            return name.Length > 0 ? name : null;
        }
        catch (CultureNotFoundException)
        {
            return null;
        }
    }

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
