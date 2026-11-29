using System.Text;
using System.Text.RegularExpressions;

namespace Mnemo.Infrastructure.Services.ImportExport.Adapters.Anki;

/// <summary>Anki lets a deletion span paragraphs and wrap an image. The card model rejects both.</summary>
internal static class AnkiClozeText
{
    private static readonly Regex DeletionRegex = new(
        @"\{\{c\d+::(?:(?!\{\{c\d+::)[\s\S])+?\}\}",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex EmptyDeletionRegex = new(@"\{\{(?<tag>c\d+)::\s*\}\}", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex MarkupRegex = new(@"<[^>]*>", RegexOptions.Compiled);

    private const string ImagePlaceholder = "[image]";

    private static readonly Regex BlankLinesRegex = new(@"[ \t]*(?:\r?\n[ \t]*){2,}", RegexOptions.Compiled);

    public static (string Html, string Images) TakeDeletionImages(string html, Regex imageTag)
    {
        if (string.IsNullOrEmpty(html) || !html.Contains("{{c", StringComparison.OrdinalIgnoreCase))
            return (html, string.Empty);

        var images = new StringBuilder();
        var kept = DeletionRegex.Replace(html, deletion =>
        {
            var found = false;
            var cleaned = imageTag.Replace(deletion.Value, image =>
            {
                images.Append(image.Value);
                found = true;
                return string.Empty;
            });
            if (!found)
                return deletion.Value;

            // A deletion left empty gets a placeholder so it stays a deletion.
            var open = cleaned.IndexOf("::", StringComparison.Ordinal) + 2;
            var text = MarkupRegex.Replace(cleaned[open..^2], string.Empty).Replace("&nbsp;", " ", StringComparison.OrdinalIgnoreCase);
            return string.IsNullOrWhiteSpace(text) ? string.Concat(cleaned.AsSpan(0, open), ImagePlaceholder, "}}") : cleaned;
        });

        return (kept, images.ToString());
    }

    public static string JoinDeletionBlocks(string text)
    {
        if (string.IsNullOrEmpty(text) || !text.Contains("{{c", StringComparison.OrdinalIgnoreCase))
            return text;

        return DeletionRegex.Replace(text, deletion =>
        {
            var open = deletion.Value.IndexOf("::", StringComparison.Ordinal) + 2;
            var body = deletion.Value[open..^2];
            return string.Concat(deletion.Value.AsSpan(0, open), BlankLinesRegex.Replace(body.Trim(), "\n"), "}}");
        });
    }

    /// <summary>The card model needs text in a deletion to make a card. Add-ons use empty ones as placeholders.</summary>
    public static string KeepEmptyDeletions(string text) =>
        string.IsNullOrEmpty(text) || !text.Contains("{{c", StringComparison.OrdinalIgnoreCase)
            ? text
            : EmptyDeletionRegex.Replace(text, match => "{{" + match.Groups["tag"].Value + ":: }}");
}
