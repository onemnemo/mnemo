using System;
using System.Globalization;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>Reads language tags out of dictionary file stems and names them in English.</summary>
public static class ProofingLanguageNames
{
    /// <summary>
    /// The language tag a dictionary file stem names. Only the leading <c>ll_RR</c> or <c>ll</c> part
    /// counts and the rest is ignored, so <c>de_DE_frami</c> gives <c>de-DE</c>. Returns false when
    /// the stem does not start with a language this machine knows.
    /// </summary>
    public static bool TryParseId(string? stem, out string id)
    {
        id = string.Empty;
        if (string.IsNullOrWhiteSpace(stem))
            return false;

        var parts = stem.Split('_', '-');
        var language = parts[0];
        if (language.Length is < 2 or > 3 || !IsAsciiLetters(language))
            return false;

        var candidate = language.ToLowerInvariant();
        if (parts.Length > 1 && parts[1].Length == 2 && IsAsciiLetters(parts[1]))
            candidate += "-" + parts[1].ToUpperInvariant();

        try
        {
            id = CultureInfo.GetCultureInfo(candidate, predefinedOnly: true).Name;
            return id.Length > 0;
        }
        catch (CultureNotFoundException)
        {
            return false;
        }
    }

    /// <summary>
    /// The English language and region names for a tag, built from the language and the region
    /// separately so <c>nb-NO</c> reads as Norwegian Bokmal and Norway. The region is empty when the
    /// tag has none or the machine cannot name it.
    /// </summary>
    public static (string Language, string Region) Describe(string id)
    {
        var parts = id.Split('-');
        var language = (Culture(parts[0]) ?? Culture(id))?.EnglishName ?? id;

        var region = string.Empty;
        var last = parts[^1];
        if (parts.Length > 1 && last.Length == 2 && IsAsciiLetters(last))
            region = RegionName(last);

        return (language, region);
    }

    private static CultureInfo? Culture(string tag)
    {
        try
        {
            return CultureInfo.GetCultureInfo(tag, predefinedOnly: true);
        }
        catch (CultureNotFoundException)
        {
            return null;
        }
    }

    private static string RegionName(string code)
    {
        try
        {
            return new RegionInfo(code).EnglishName;
        }
        catch (ArgumentException)
        {
            return string.Empty;
        }
    }

    private static bool IsAsciiLetters(string value)
    {
        foreach (var c in value)
        {
            if (!char.IsAsciiLetter(c))
                return false;
        }

        return true;
    }
}
