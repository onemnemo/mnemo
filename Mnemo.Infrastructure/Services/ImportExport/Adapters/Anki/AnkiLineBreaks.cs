using System.Text;
using System.Text.RegularExpressions;

namespace Mnemo.Infrastructure.Services.ImportExport.Adapters.Anki;

/// <summary>Turns the line-moving tags of an Anki field into line breaks, the way Anki shows them.</summary>
internal static class AnkiLineBreaks
{
    /// <summary>
    /// Tags that move the text to a new line. A block element starts and ends on a line of its own,
    /// as it does in Anki, and a table cell sits beside the one before it on its row's line.
    /// </summary>
    private static readonly Regex LineTagRegex = new(
        @"<\s*(?<close>/)?\s*(?<name>br|div|p|li|ul|ol|tr|td|th|table|h[1-6]|blockquote|pre)\b[^>]*>",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    /// <summary>
    /// Turns line-moving tags into line breaks. A break is added only when the line has text on it, so
    /// text next to a div is split the way Anki shows it, and an empty div or a break at the end of a
    /// block does not add a second blank line. A break tag always adds a line.
    /// </summary>
    public static string Apply(string html)
    {
        var text = new StringBuilder(html.Length);
        var copied = 0;
        foreach (Match tag in LineTagRegex.Matches(html))
        {
            text.Append(html, copied, tag.Index - copied);
            copied = tag.Index + tag.Length;

            var name = tag.Groups["name"].Value;
            if (name.Equals("br", StringComparison.OrdinalIgnoreCase))
                text.Append('\n');
            else if (name.Equals("td", StringComparison.OrdinalIgnoreCase) || name.Equals("th", StringComparison.OrdinalIgnoreCase))
                text.Append(tag.Groups["close"].Success ? " " : string.Empty);
            else if (!AtLineStart(text))
                text.Append('\n');
        }

        text.Append(html, copied, html.Length - copied);
        return text.ToString();
    }

    private static bool AtLineStart(StringBuilder text)
    {
        for (var i = text.Length - 1; i >= 0; i--)
        {
            if (text[i] == '\n')
                return true;
            if (text[i] is not (' ' or '\t' or '\r'))
                return false;
        }

        return true;
    }
}
