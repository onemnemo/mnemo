using System.Text;
using System.Text.RegularExpressions;

namespace Mnemo.Infrastructure.Services.ImportExport.Adapters.Anki;

/// <summary>
/// Reshapes an Anki cloze field so the deletions in it read as one deletion each. Anki lets a
/// deletion run across paragraphs and wrap an image, which the card model's deletion pattern does
/// not accept.
/// </summary>
internal static class AnkiClozeText
{
    // A deletion ends at the first closing braces and may not contain the start of another.
    private static readonly Regex DeletionRegex = new(
        @"\{\{c\d+::(?:(?!\{\{c\d+::)[\s\S])+?\}\}",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex EmptyDeletionRegex = new(@"\{\{(?<tag>c\d+)::\s*\}\}", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex MarkupRegex = new(@"<[^>]*>", RegexOptions.Compiled);

    /// <summary>What an emptied deletion says, which the card shows hidden and then, on the back, beside the picture.</summary>
    private const string ImagePlaceholder = "[image]";

    private static readonly Regex BlankLinesRegex = new(@"[ \t]*(?:\r?\n[ \t]*){2,}", RegexOptions.Compiled);

    /// <summary>
    /// Takes the images out of the deletions of a field. They are returned as tags so that they can
    /// be shown with the answer, since a picture cannot be hidden inside the text. Every card of the
    /// note gets them, so a sibling deletion loses a picture that Anki would show as context.
    /// </summary>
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

            // A deletion that held only a picture keeps a word to hide, so it is still a deletion.
            var open = cleaned.IndexOf("::", StringComparison.Ordinal) + 2;
            var text = MarkupRegex.Replace(cleaned[open..^2], string.Empty).Replace("&nbsp;", " ", StringComparison.OrdinalIgnoreCase);
            return string.IsNullOrWhiteSpace(text) ? string.Concat(cleaned.AsSpan(0, open), ImagePlaceholder, "}}") : cleaned;
        });

        return (kept, images.ToString());
    }

    /// <summary>
    /// Closes the blank lines inside a deletion, which are the paragraph breaks and empty blocks a
    /// rich editor leaves in it, and trims the deletion's ends.
    /// </summary>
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

    /// <summary>
    /// Gives a deletion with nothing in it a space to hide. Anki makes a card for the number and
    /// shows an empty deletion as a placeholder, which add-ons use as an extra card that reveals
    /// everything. The card model needs something inside the braces, and without it the marker
    /// stays in the text and the card is not made.
    /// </summary>
    public static string KeepEmptyDeletions(string text) =>
        string.IsNullOrEmpty(text) || !text.Contains("{{c", StringComparison.OrdinalIgnoreCase)
            ? text
            : EmptyDeletionRegex.Replace(text, match => "{{" + match.Groups["tag"].Value + ":: }}");
}
