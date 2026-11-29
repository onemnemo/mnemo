using System.Text;
using System.Text.RegularExpressions;

namespace Mnemo.Infrastructure.Services.ImportExport.Adapters.Anki;

/// <summary>Stock Anki renders MathJax delimiters, not bare dollars. An export writes them back.</summary>
internal static class AnkiMathDelimiters
{
    // A lone backslash paren is prose. Rewriting it would put the rest of the card in a formula.
    private static readonly Regex InlineMathRegex = new(@"\\\((?<body>[^\n]+?)\\\)", RegexOptions.Compiled);
    private static readonly Regex DisplayMathRegex = new(@"\\\[(?<body>.+?)\\\]", RegexOptions.Compiled | RegexOptions.Singleline);

    private static readonly Regex BracketInlineMathRegex = new(@"\[\$\](?<body>.+?)\[/\$\]", RegexOptions.Compiled | RegexOptions.Singleline);
    private static readonly Regex BracketDisplayMathRegex = new(@"\[\$\$\](?<body>.+?)\[/\$\$\]", RegexOptions.Compiled | RegexOptions.Singleline);

    // A break tag or a blank line inside the pair means the delimiters are not one formula.
    private static readonly Regex WrappedInlineMathRegex = new(
        @"\\\((?<body>(?:(?!<\s*/?\s*(?:br|div|p|li|ul|ol|tr|td|th|h[1-6]|blockquote|pre)\b)[^\n]|\n(?!\s*\n))+?)\\\)",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex LineBreakRegex = new(@"[ \t]*\r?\n[ \t]*", RegexOptions.Compiled);

    /// <summary>Run before break tags become line breaks. Only a layout break is joined.</summary>
    public static string JoinWrappedFormulas(string html) =>
        string.IsNullOrEmpty(html) || !html.Contains('\n')
            ? html
            : WrappedInlineMathRegex.Replace(html, match =>
                @"\(" + LineBreakRegex.Replace(match.Groups["body"].Value, " ") + @"\)");

    public static string ToCardText(string text)
    {
        if (string.IsNullOrEmpty(text))
            return text;

        // The bracket forms come first. Their bodies can contain the backslash forms' characters.
        var normalized = BracketDisplayMathRegex.Replace(text, "$$$$${body}$$$$");
        normalized = BracketInlineMathRegex.Replace(normalized, StoredInline(normalized));
        normalized = DisplayMathRegex.Replace(normalized, "$$$$${body}$$$$");
        normalized = InlineMathRegex.Replace(normalized, StoredInline(normalized));
        return normalized;
    }

    private static MatchEvaluator StoredInline(string input) => match =>
    {
        var body = CardMath.ForStorage(match.Groups["body"].Value, input.AsSpan(match.Index + match.Length));
        return body.Length == 0 ? match.Value : "$" + body + "$";
    };

    /// <summary><see cref="CardMath"/> decides what counts as a formula. The card renderer does the same.</summary>
    public static string ToAnkiField(string text, Func<string, string>? mapText = null)
    {
        if (string.IsNullOrEmpty(text))
            return text;

        var field = new StringBuilder(text.Length + 8);
        foreach (var piece in CardMath.Split(text))
        {
            field.Append(piece.Kind switch
            {
                CardMathKind.Inline => $@"\({piece.Value}\)",
                CardMathKind.Display => $@"\[{piece.Value}\]",
                _ => mapText is null ? piece.Value : mapText(piece.Value),
            });
        }

        return field.ToString();
    }
}
