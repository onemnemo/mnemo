using System.Text;
using System.Text.RegularExpressions;

namespace Mnemo.Infrastructure.Services.ImportExport.Adapters.Anki;

/// <summary>
/// Finds drawings written straight into a field as <c>&lt;svg&gt;</c> elements, so they can be stored
/// as images the way a referenced file is.
/// </summary>
internal static class AnkiInlineSvg
{
    private static readonly Regex TagRegex = new(@"<(?<close>/)?svg\b[^>]*?(?<self>/)?>", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex RootRegex = new(@"^<svg\b(?<attrs>[^>]*?)(?<self>/?)>", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private const string SvgNamespace = "http://www.w3.org/2000/svg";

    /// <summary>The field without its drawings, and each drawing as an XML document.</summary>
    public static (string Html, IReadOnlyList<string> Drawings) Take(string html)
    {
        if (string.IsNullOrEmpty(html) || !html.Contains("<svg", StringComparison.OrdinalIgnoreCase))
            return (html, []);

        var kept = new StringBuilder();
        var drawings = new List<string>();
        var copied = 0;
        var depth = 0;
        var start = -1;
        foreach (Match tag in TagRegex.Matches(html))
        {
            if (tag.Groups["close"].Success)
            {
                if (depth == 0 || --depth > 0)
                    continue;
                drawings.Add(WithNamespace(html[start..(tag.Index + tag.Length)]));
                copied = tag.Index + tag.Length;
                continue;
            }

            if (depth == 0)
            {
                kept.Append(html, copied, tag.Index - copied);
                copied = tag.Index;
                start = tag.Index;
                if (tag.Groups["self"].Success)
                {
                    drawings.Add(WithNamespace(tag.Value));
                    copied = tag.Index + tag.Length;
                    continue;
                }
            }
            else if (tag.Groups["self"].Success)
            {
                continue;
            }

            depth++;
        }

        kept.Append(html, copied, html.Length - copied);
        return (kept.ToString(), drawings);
    }

    private static string WithNamespace(string svg)
    {
        var root = RootRegex.Match(svg);
        return !root.Success || root.Groups["attrs"].Value.Contains("xmlns=", StringComparison.OrdinalIgnoreCase)
            ? svg
            : $"<svg xmlns=\"{SvgNamespace}\"{svg["<svg".Length..]}";
    }
}
