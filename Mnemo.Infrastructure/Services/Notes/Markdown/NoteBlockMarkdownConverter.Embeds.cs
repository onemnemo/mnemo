using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Markdown;

/// <summary>One image reference in a markdown file, written as <c>![alt](target)</c> or <c>![[target|300]]</c>.</summary>
public sealed record MarkdownImageEmbed(string Source, string Target, string Alt, double Width);

public static partial class NoteBlockMarkdownConverter
{
    private const double MinImportedImageWidth = 80;
    private const double MaxImportedImageWidth = 1600;

    private static readonly HashSet<string> EmbedImageExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg",
    };

    private static readonly Regex UrlSchemePattern = new(@"^[A-Za-z][A-Za-z0-9+.-]+:", RegexOptions.Compiled);
    private static readonly Regex ImageSizePattern = new(@"^\s*(\d{1,5})(?:\s*x\s*\d{1,5})?\s*$", RegexOptions.Compiled);
    private static readonly Regex ListItemPattern = new(@"^\s*(?:[-*+]\s|\d{1,9}[.)]\s|-\s*\[)", RegexOptions.Compiled);
    private static readonly Regex MarkerOnlyPattern = new(@"^\s*(?:[-*+]|\d{1,9}[.)]|#{1,6})?\s*$", RegexOptions.Compiled);

    /// <summary>
    /// Reads a file that may link to images beside it. Every image reference outside code and math is handed to
    /// <paramref name="resolve"/>. A stored asset name makes an image block, an empty string leaves the line as it was
    /// written, and null keeps the reference as visible text. With <paramref name="flattenWikiLinks"/> set,
    /// <c>[[Note|label]]</c> becomes its label.
    /// </summary>
    public static async System.Threading.Tasks.Task<List<Block>> DeserializeWithEmbedsAsync(
        string markdown,
        Func<MarkdownImageEmbed, System.Threading.Tasks.Task<string?>> resolve,
        bool flattenWikiLinks)
    {
        if (string.IsNullOrWhiteSpace(markdown))
            return [];

        var lines = SplitLines(markdown);
        var joinParagraphs = SeparatesBlocksWithBlankLines(lines);
        var marker = "mnemo-embed-" + Guid.NewGuid().ToString("N") + ":";
        var placed = new List<(string Asset, MarkdownImageEmbed Embed)>();
        var output = new List<string>(lines.Length);
        var pending = new List<string>();
        string? fence = null;
        var quotedFence = false;
        var inMath = false;
        var inList = false;

        for (var i = 0; i < lines.Length; i++)
        {
            var line = lines[i];
            var quoteLength = QuotePrefixLength(line);
            var inner = line[quoteLength..];

            // A fence opened inside a quote ends with the quote.
            if (quotedFence && quoteLength == 0)
                (fence, quotedFence) = (null, false);

            if (fence is not null)
            {
                output.Add(line);
                if (ClosesFence(inner, fence))
                    (fence, quotedFence) = (null, false);
            }
            else if (inMath)
            {
                output.Add(line);
                inMath = inner.Trim() != "$$";
            }
            else if (CodeFenceOf(inner.TrimStart()) is { } opened)
            {
                // A fence that never closes would take a held image into the code.
                if (quoteLength == 0)
                    Flush(pending, output);
                output.Add(line);
                (fence, quotedFence) = (opened, quoteLength > 0);
            }
            else if (inner.Trim() == "$$" && HasFenceClose(lines, i + 1))
            {
                output.Add(line);
                inMath = true;
            }
            else
            {
                var (text, kept) = await RewriteLineAsync(line, quoteLength, resolve, flattenWikiLinks, marker, placed, pending)
                    .ConfigureAwait(false);
                if (kept)
                    output.Add(text);
            }

            if (ListItemPattern.IsMatch(line))
                inList = true;
            else if (line.Length > 0 && !char.IsWhiteSpace(line[0]))
                inList = false;

            if (pending.Count > 0 && fence is null && !inMath && !(inList && ListGoesOn(lines, i)) && ClosesRun(lines, i, joinParagraphs))
                Flush(pending, output);
        }

        Flush(pending, output);
        var blocks = Deserialize(output.ToArray(), joinParagraphs);
        PlaceImages(blocks, marker, placed);
        return blocks;
    }

    private static void Flush(List<string> pending, List<string> output)
    {
        output.AddRange(pending);
        pending.Clear();
    }

    /// <summary>An image block cannot sit inside a paragraph, quote or table so it waits for the end of that run.</summary>
    private static bool ClosesRun(string[] lines, int index, bool joinParagraphs)
    {
        if (index + 1 >= lines.Length)
            return true;

        var line = lines[index];
        var next = lines[index + 1];
        if (line.TrimStart().StartsWith('>'))
            return !next.TrimStart().StartsWith('>');
        if (HasCellPipe(line) && HasCellPipe(next))
            return false;
        if (MarkdownHardBreak.EndsWithMarker(line) || SetextH1UnderlinePattern.IsMatch(next.Trim()))
            return false;
        return !joinParagraphs || OpensBlock(lines, index + 1, anyNumberOpens: false);
    }

    /// <summary>An image placed between two items would end the list and lift the items nested after it.</summary>
    private static bool ListGoesOn(string[] lines, int index)
    {
        for (var j = index + 1; j < lines.Length; j++)
        {
            if (lines[j].Trim().Length > 0)
                return char.IsWhiteSpace(lines[j][0]) || ListItemPattern.IsMatch(lines[j]);
        }

        return false;
    }

    private static int QuotePrefixLength(string line)
    {
        var length = 0;
        for (var k = 0; k < line.Length; k++)
        {
            if (line[k] == '>')
                length = k + 1;
            else if (line[k] is not (' ' or '\t'))
                break;
        }

        return length;
    }

    private static async System.Threading.Tasks.Task<(string Text, bool Kept)> RewriteLineAsync(
        string line,
        int quoteLength,
        Func<MarkdownImageEmbed, System.Threading.Tasks.Task<string?>> resolve,
        bool flattenWikiLinks,
        string marker,
        List<(string Asset, MarkdownImageEmbed Embed)> placed,
        List<string> pending)
    {
        var found = FindReferences(line, flattenWikiLinks);
        if (found.Count == 0)
            return (line, true);

        // Both are built so a line holding only images can be told from one that also has text.
        var text = new StringBuilder();
        var rest = new StringBuilder();
        var images = 0;
        var at = 0;
        foreach (var reference in found)
        {
            var before = line[at..reference.Start];
            text.Append(before);
            rest.Append(before);
            at = reference.Start + reference.Length;
            var source = line.Substring(reference.Start, reference.Length);

            if (reference.Embed is not { } embed)
            {
                var label = EscapeLabel(reference.Label);
                text.Append(label);
                rest.Append(label);
                continue;
            }

            var asset = await resolve(embed).ConfigureAwait(false);
            if (asset is { Length: > 0 })
            {
                pending.Add($"![]({marker}{placed.Count.ToString(CultureInfo.InvariantCulture)})");
                placed.Add((asset, embed));
                images++;
                text.Append(EscapeLabel(embed.Alt.Length > 0 ? embed.Alt : FileNameOf(embed.Target)));
                continue;
            }

            // A table cell writes the pipe escaped and the reader should see it plain.
            var kept = asset is null ? EscapeAll(source.Replace("\\|", "|", StringComparison.Ordinal)) : source;
            text.Append(kept);
            rest.Append(kept);
        }

        text.Append(line, at, line.Length - at);
        rest.Append(line, at, line.Length - at);

        var remainder = rest.ToString();
        if (images > 0 && MarkerOnlyPattern.IsMatch(remainder[Math.Min(quoteLength, remainder.Length)..]))
            return (string.Empty, false);

        return (text.ToString(), true);
    }

    private readonly record struct LineReference(int Start, int Length, MarkdownImageEmbed? Embed, string Label);

    private static List<LineReference> FindReferences(string line, bool wikiLinks)
    {
        var found = new List<LineReference>();
        var k = 0;
        while (k < line.Length)
        {
            var ch = line[k];
            if (ch == '\\')
            {
                k += 2;
            }
            else if (ch == '`')
            {
                var end = k;
                while (end < line.Length && line[end] == '`')
                    end++;
                var close = ClosingTicks(line, end - k, end);
                k = close < 0 ? end : close + (end - k);
            }
            else if (ch == '$')
            {
                k = AfterMath(line, k);
            }
            else if (string.CompareOrdinal(line, k, "<!--", 0, 4) == 0 && line.IndexOf("-->", k + 4, StringComparison.Ordinal) is var comment and >= 0)
            {
                k = comment + 3;
            }
            else if (ch == '!' && ReadWikiEmbed(line, k, out var wikiEmbed))
            {
                if (wikiEmbed.Embed is not null)
                    found.Add(wikiEmbed);
                k += wikiEmbed.Length;
            }
            else if (ch == '!' && ReadImage(line, k, out var image))
            {
                if (image.Embed is not null)
                    found.Add(image);
                k += image.Length;
            }
            else if (wikiLinks && ch == '[' && (k == 0 || line[k - 1] != '!') && ReadWikiLink(line, k, out var link))
            {
                found.Add(link);
                k += link.Length;
            }
            else
            {
                k++;
            }
        }

        return found;
    }

    private static int AfterMath(string line, int open)
    {
        var width = open + 1 < line.Length && line[open + 1] == '$' ? 2 : 1;
        var start = open + width;
        if (start >= line.Length || (width == 1 && char.IsWhiteSpace(line[start])))
            return start;
        for (var k = start; k < line.Length; k++)
        {
            if (line[k] == '\\')
                k++;
            else if (line[k] == '$' && (width == 1 ? !char.IsWhiteSpace(line[k - 1]) : k + 1 < line.Length && line[k + 1] == '$'))
                return k + width;
        }

        return start;
    }

    private static bool ReadWikiInner(string line, int open, out string[] parts, out int end)
    {
        parts = [];
        end = open;
        if (string.CompareOrdinal(line, open, "[[", 0, 2) != 0)
            return false;
        var close = line.IndexOf("]]", open + 2, StringComparison.Ordinal);
        if (close < 0)
            return false;
        var inner = line[(open + 2)..close];
        if (inner.Length == 0 || inner.Contains('[') || inner.Contains(']'))
            return false;
        // A table cell writes the separator as an escaped pipe.
        parts = inner.Replace("\\|", "|", StringComparison.Ordinal).Split('|');
        end = close + 2;
        return true;
    }

    private static bool ReadWikiEmbed(string line, int bang, out LineReference reference)
    {
        reference = default;
        if (!ReadWikiInner(line, bang + 1, out var parts, out var end))
            return false;

        MarkdownImageEmbed? embed = null;
        var target = parts[0].Split('#')[0].Trim();
        if (IsEmbedImage(target))
        {
            var width = 0d;
            var alt = new List<string>();
            foreach (var part in parts.Skip(1))
            {
                if (ReadWidth(part) is { } sized)
                    width = sized;
                else if (part.Trim().Length > 0)
                    alt.Add(part.Trim());
            }

            embed = new MarkdownImageEmbed(line[bang..end], target, string.Join('|', alt), width);
        }

        reference = new LineReference(bang, end - bang, embed, string.Empty);
        return true;
    }

    private static bool ReadWikiLink(string line, int open, out LineReference reference)
    {
        reference = default;
        if (!ReadWikiInner(line, open, out var parts, out var end))
            return false;
        // A bracketed link label and the app's own page reference are not wiki links.
        if ((end < line.Length && line[end] is '(' or '[' or ':') || parts[0].StartsWith("page:", StringComparison.Ordinal))
            return false;

        var label = parts.Length > 1 ? string.Join('|', parts.Skip(1)).Trim() : string.Empty;
        if (label.Length == 0)
        {
            var segments = parts[0].Split('#', StringSplitOptions.TrimEntries)
                .Where(s => s.Length > 0 && !s.StartsWith('^'));
            label = string.Join(" > ", segments);
        }

        if (label.Length == 0)
            return false;
        reference = new LineReference(open, end - open, null, label);
        return true;
    }

    private static bool ReadImage(string line, int bang, out LineReference reference)
    {
        reference = default;
        if (bang + 1 >= line.Length || line[bang + 1] != '[')
            return false;
        var altEnd = Matching(line, bang + 1, '[', ']');
        if (altEnd < 0 || altEnd + 1 >= line.Length || line[altEnd + 1] != '(')
            return false;
        var close = Matching(line, altEnd + 1, '(', ')');
        if (close < 0)
            return false;

        var alt = UnescapeImageAlt(line[(bang + 2)..altEnd]);
        var width = 0d;
        var pipe = alt.LastIndexOf('|');
        if (pipe >= 0 && ReadWidth(alt[(pipe + 1)..]) is { } sized)
        {
            width = sized;
            alt = alt[..pipe].TrimEnd('\\');
        }

        var target = ImageTarget(line[(altEnd + 2)..close]);
        MarkdownImageEmbed? embed = null;
        var isDrivePath = target.Length > 2 && target[1] == ':';
        if (IsEmbedImage(target) && (isDrivePath || !UrlSchemePattern.IsMatch(target)))
            embed = new MarkdownImageEmbed(line[bang..(close + 1)], target, alt, width);

        reference = new LineReference(bang, close + 1 - bang, embed, string.Empty);
        return true;
    }

    private static string ImageTarget(string raw)
    {
        var target = raw.Trim();
        if (target.StartsWith('<') && target.IndexOf('>') is var end and > 0)
            return target[1..end].Trim();
        var quote = target.IndexOf(" \"", StringComparison.Ordinal);
        if (quote >= 0 && target.EndsWith('"'))
            target = target[..quote].TrimEnd();
        return target;
    }

    private static int Matching(string line, int open, char opener, char closer)
    {
        var depth = 0;
        for (var k = open; k < line.Length; k++)
        {
            if (line[k] == '\\')
                k++;
            else if (line[k] == opener)
                depth++;
            else if (line[k] == closer && --depth == 0)
                return k;
        }

        return -1;
    }

    private static bool IsEmbedImage(string target)
    {
        var dot = target.LastIndexOf('.');
        return dot >= 0 && EmbedImageExtensions.Contains(target[dot..]);
    }

    private static double? ReadWidth(string text)
    {
        var match = ImageSizePattern.Match(text);
        return match.Success
            ? Math.Clamp(double.Parse(match.Groups[1].Value, CultureInfo.InvariantCulture), MinImportedImageWidth, MaxImportedImageWidth)
            : null;
    }

    private static string FileNameOf(string target) => target.Split('/', '\\')[^1];

    /// <summary>A label that lands at the start of a line or list item must not turn it into a list or a heading.</summary>
    private static string EscapeLabel(string text) => EscapeBlockStart(EscapeInline(text));

    private static string EscapeInline(string text)
    {
        var sb = new StringBuilder(text.Length);
        foreach (var ch in text)
        {
            if (ch is '\\' or '`' or '*' or '_' or '~' or '[' or ']' or '<' or '$' or '|')
                sb.Append('\\');
            sb.Append(ch);
        }

        return sb.ToString();
    }

    private static string EscapeAll(string text)
    {
        var sb = new StringBuilder(text.Length * 2);
        foreach (var ch in text)
        {
            if (ch < 128 && (char.IsPunctuation(ch) || char.IsSymbol(ch)))
                sb.Append('\\');
            sb.Append(ch);
        }

        return sb.ToString();
    }

    private static void PlaceImages(List<Block> blocks, string marker, List<(string Asset, MarkdownImageEmbed Embed)> placed)
    {
        foreach (var block in blocks)
        {
            if (block.Payload is ImagePayload image && image.Path.StartsWith(marker, StringComparison.Ordinal))
            {
                var (asset, embed) = placed[int.Parse(image.Path[marker.Length..], CultureInfo.InvariantCulture)];
                block.Payload = new ImagePayload(asset, embed.Alt, embed.Width);
                block.Spans = new List<InlineSpan> { InlineSpan.Plain(embed.Alt) };
            }

            if (block.Children is { } children)
                PlaceImages(children, marker, placed);
        }
    }
}
