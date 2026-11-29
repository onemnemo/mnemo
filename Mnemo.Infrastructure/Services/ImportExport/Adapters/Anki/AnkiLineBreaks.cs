using System.Text;
using System.Text.RegularExpressions;

namespace Mnemo.Infrastructure.Services.ImportExport.Adapters.Anki;

internal static class AnkiLineBreaks
{
    /// <summary>A table cell sits beside the one before it on its row's line.</summary>
    private static readonly Regex LineTagRegex = new(
        @"<\s*(?<close>/)?\s*(?<name>br|div|p|li|ul|ol|tr|td|th|table|h[1-6]|blockquote|pre)\b[^>]*>",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    /// <summary>A block adds a break only when its line has text. A break tag always adds one.</summary>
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
