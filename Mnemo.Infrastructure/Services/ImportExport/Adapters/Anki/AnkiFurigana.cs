using System.Text.RegularExpressions;

namespace Mnemo.Infrastructure.Services.ImportExport.Adapters.Anki;

internal enum AnkiFuriganaFilter
{
    Furigana = 1,

    Kana = 2,

    Kanji = 3,
}

/// <summary>Bracket readings are read only under a template filter. Brackets are ordinary text elsewhere.</summary>
internal static class AnkiFurigana
{
    // The base runs back to the last space or tag. Decks put a space before each word with a reading.
    private static readonly Regex ReadingRegex = new(@" ?(?<base>[^ >]+?)\[(?<reading>.+?)\]", RegexOptions.Compiled);

    private static readonly Regex RubyElementRegex = new(
        @"<ruby\b[^>]*>(?<inner>[\s\S]*?)</ruby>", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex RubyPairRegex = new(
        @"(?<base>(?:(?!<rt\b)[\s\S])+?)<rt\b[^>]*>(?<reading>[\s\S]*?)</rt>", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex RubyNoiseRegex = new(
        @"<rp\b[^>]*>[\s\S]*?</rp>|</?rb\b[^>]*>", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex CardRubyRegex = new(@"(?<!!)\[(?<base>[^\[\]\n<]+)\]\((?<reading>[^()\n]+)\)", RegexOptions.Compiled);

    private static readonly Regex AnyTagRegex = new(@"<[^>]+>", RegexOptions.Compiled);

    public static AnkiFuriganaFilter? FilterFor(string name) => name.Trim().ToLowerInvariant() switch
    {
        "furigana" => AnkiFuriganaFilter.Furigana,
        "kana" => AnkiFuriganaFilter.Kana,
        "kanji" => AnkiFuriganaFilter.Kanji,
        _ => null,
    };

    public static string Apply(AnkiFuriganaFilter filter, string html)
    {
        if (string.IsNullOrEmpty(html) || !html.Contains('['))
            return html;

        return ReadingRegex.Replace(html, match =>
        {
            var reading = match.Groups["reading"].Value;
            if (reading.StartsWith("sound:", StringComparison.OrdinalIgnoreCase))
                return match.Value;

            var baseText = match.Groups["base"].Value;
            return filter switch
            {
                AnkiFuriganaFilter.Kana => reading,
                AnkiFuriganaFilter.Kanji => baseText,
                _ => Ruby(baseText, reading),
            };
        });
    }

    public static string FromRubyElements(string html)
    {
        if (string.IsNullOrEmpty(html) || !html.Contains("<ruby", StringComparison.OrdinalIgnoreCase))
            return html;

        return RubyElementRegex.Replace(html, element =>
        {
            var inner = RubyNoiseRegex.Replace(element.Groups["inner"].Value, string.Empty);
            var text = new System.Text.StringBuilder();
            var read = 0;
            foreach (Match pair in RubyPairRegex.Matches(inner))
            {
                text.Append(Ruby(AnyTagRegex.Replace(pair.Groups["base"].Value, string.Empty), AnyTagRegex.Replace(pair.Groups["reading"].Value, string.Empty)));
                read = pair.Index + pair.Length;
            }

            return text.Append(inner.AsSpan(read)).ToString();
        });
    }

    public static string ToRubyElements(string text) =>
        text.Contains("](", StringComparison.Ordinal)
            ? CardRubyRegex.Replace(text, match =>
                IsRuby(match.Groups["base"].Value, match.Groups["reading"].Value.Trim())
                    ? $"<ruby>{match.Groups["base"].Value}<rt>{match.Groups["reading"].Value.Trim()}</rt></ruby>"
                    : match.Value)
            : text;

    /// <summary>A pair the card renderer would not read as ruby is written with the reading in parentheses.</summary>
    public static string Ruby(string baseText, string reading)
    {
        var trimmed = reading.Trim();
        if (baseText.Length == 0 || trimmed.Length == 0)
            return baseText + trimmed;

        return IsRuby(baseText, trimmed) ? $"[{baseText}]({trimmed})" : $"{baseText}({trimmed})";
    }

    /// <summary>Must match rubyAt in card-format.ts. ruby-pairs.json pins both.</summary>
    public static bool IsRuby(string baseText, string reading) =>
        baseText.Length > 0 && baseText.EnumerateRunes().All(IsBaseCharacter)
        && reading.Length > 0 && reading.EnumerateRunes().All(IsReadingCharacter);

    // The same ranges are written out as RUBY_BASE in card-format.ts. Change both together.
    private static readonly (int From, int To)[] BaseRanges =
    [
        (0x2E80, 0x2FDF), (0x3005, 0x3007), (0x3021, 0x3029), (0x3038, 0x303B), (0x3041, 0x3096),
        (0x309D, 0x309F), (0x30A1, 0x30FA), (0x30FC, 0x30FF), (0x31F0, 0x31FF), (0x3400, 0x4DBF),
        (0x4E00, 0x9FFF), (0xF900, 0xFAFF), (0xFF66, 0xFF9D), (0x20000, 0x2FA1F), (0x30000, 0x3134F),
    ];

    private static bool IsBaseCharacter(System.Text.Rune rune) =>
        BaseRanges.Any(range => rune.Value >= range.From && rune.Value <= range.To);

    private static bool IsReadingCharacter(System.Text.Rune rune) =>
        System.Text.Rune.IsLetter(rune)
        || rune.Value is ' ' or '\'' or '-' or 'ー' or '・'
        || System.Text.Rune.GetUnicodeCategory(rune) is System.Globalization.UnicodeCategory.NonSpacingMark
            or System.Globalization.UnicodeCategory.SpacingCombiningMark
            or System.Globalization.UnicodeCategory.EnclosingMark;
}
