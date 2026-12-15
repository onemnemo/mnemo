using System.Text.RegularExpressions;

namespace Mnemo.Infrastructure.Services.Notes.Markdown;

/// <summary>
/// A YAML front matter block at the top of a Markdown file, as a database row's export and tools like Obsidian
/// write it. Notes have no place for it yet, so an import leaves it out instead of reading it as a divider and a
/// heading.
/// </summary>
public static partial class MarkdownFrontMatter
{
    private const int MaxLines = 500;

    /// <summary>A key and a value, a list item under a key, or a blank line.</summary>
    [GeneratedRegex(@"^(\s*-\s.*|\s*-\s*|\s*(""([^""\\]|\\.)*""|'[^']*'|[^\s:#][^:]*):(\s.*)?|\s*)$")]
    private static partial Regex FrontMatterLine();

    /// <summary>A key line whose key is quoted, as this app's export writes it.</summary>
    [GeneratedRegex(@"^\s*(""([^""\\]|\\.)*""|'[^']*'):(\s.*)?$")]
    private static partial Regex QuotedKeyLine();

    /// <summary>A key line whose key is one word, as YAML tools write it.</summary>
    [GeneratedRegex(@"^[A-Za-z_][\w.-]*:(\s.*)?$")]
    private static partial Regex WordKeyLine();

    /// <summary>
    /// The text after a leading front matter block, or the text as it is when it does not start with one. A block
    /// counts when a key is quoted, or when it has at least two keys of one word each, so a single line like
    /// "Summary: this week" between two dividers stays.
    /// </summary>
    public static string Strip(string markdown)
    {
        ArgumentNullException.ThrowIfNull(markdown);
        var text = markdown.TrimStart('﻿');
        var lines = text.Split('\n');
        if (lines.Length < 2 || lines[0].TrimEnd('\r') != "---")
            return markdown;

        var quoted = false;
        var words = 0;
        var otherKeys = false;
        for (var i = 1; i < lines.Length && i <= MaxLines; i++)
        {
            var line = lines[i].TrimEnd('\r');
            if (line == "---")
            {
                var isFrontMatter = quoted || (words >= 2 && !otherKeys);
                return i == 1 || !isFrontMatter ? markdown : string.Join('\n', lines.Skip(i + 1)).TrimStart('\r', '\n');
            }

            if (!FrontMatterLine().IsMatch(line))
                return markdown;
            if (QuotedKeyLine().IsMatch(line))
                quoted = true;
            else if (WordKeyLine().IsMatch(line))
                words++;
            else if (line.Contains(':', StringComparison.Ordinal) && !line.TrimStart().StartsWith('-'))
                otherKeys = true;
        }

        return markdown;
    }
}
