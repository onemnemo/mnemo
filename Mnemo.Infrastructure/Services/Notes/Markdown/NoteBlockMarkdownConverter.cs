using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using Mnemo.Core.Formatting;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Markdown;

public static partial class NoteBlockMarkdownConverter
{
    /// <summary>An empty Text block is written as EmptyParagraph so the blank line rule keeps it. The result is not trimmed because a trailing hard break needs its newline.</summary>
    public static string Serialize(IReadOnlyList<Block> blocks) => JoinBlocks(blocks);

    public static string SerializeBlock(Block block) => SerializeBlock(block, 1, 0);

    private static string SerializeBlock(Block block, int listNumber, int listDepth)
    {
        block.EnsureSpans();
        var body = block.Type is BlockType.Code or BlockType.Divider or BlockType.Equation or BlockType.Sketch
            ? block.Content
            : InlineMarkdownSerializer.SerializeSpans(block.Spans);
        var isChecked = GetChecklistChecked(block);
        return block.Type switch
        {
            BlockType.Page => block.Payload is PagePayload pp
                ? "[[" + "page:" + pp.ReferenceNoteId + "]]"
                : "[[page:]]",
            BlockType.Text => SerializeParagraph(body),
            BlockType.Heading1 => $"# {body}",
            BlockType.Heading2 => $"## {body}",
            BlockType.Heading3 => $"### {body}",
            BlockType.Heading4 => $"#### {body}",
            BlockType.BulletList => WithNestedItems($"- {body}", block, BulletChildIndent, listDepth + 1),
            BlockType.NumberedList => WithNestedItems($"{listNumber}. {body}", block, NumberedChildIndent(listNumber), listDepth + 1),
            BlockType.Checklist => WithNestedItems(isChecked ? $"- [x] {body}" : $"- [ ] {body}", block, BulletChildIndent, listDepth + 1),
            BlockType.Quote => "> " + body.Replace("\n", "\n> ", StringComparison.Ordinal),
            BlockType.Callout => SerializeCallout(block, body),
            BlockType.Code => SerializeCodeFence(block),
            BlockType.Sketch => SerializeSketchFence(block),
            BlockType.Divider => "---",
            BlockType.Equation => "$$\n" + GetEquationLatex(block) + "\n$$",
            BlockType.Image => $"![{EscapeImageAlt(GetImageAlt(block))}]({GetImagePath(block)})",
            BlockType.TwoColumn or BlockType.ColumnGroup => JoinBlocks([block]),
            BlockType.Table => SerializeTable(block),
            _ => body
        };
    }

    /// <summary>A child sits at its parent's content column because CommonMark readers nest on it.</summary>
    private const string BulletChildIndent = "  ";

    private static string NumberedChildIndent(int listNumber) =>
        new(' ', listNumber.ToString(System.Globalization.CultureInfo.InvariantCulture).Length + 2);

    private static string WithNestedItems(string head, Block item, string indent, int childDepth)
    {
        if (item.Children is not { Count: > 0 } children)
            return head;

        var sb = new System.Text.StringBuilder(head);
        var run = new ListRun(childDepth);
        foreach (var child in children.OrderBy(c => c.Order))
        {
            var number = run.Next(child);
            sb.AppendLine();
            if (run.OpensPastOne)
                sb.AppendLine();
            sb.Append(IndentLines(SerializeBlock(child, number, childDepth), indent));
        }

        return sb.ToString();
    }

    /// <summary>A blank line stays blank so it still reads as a break.</summary>
    private static string IndentLines(string text, string indent)
    {
        var lines = text.Split('\n');
        for (var i = 0; i < lines.Length; i++)
        {
            if (lines[i].Length > 0 && lines[i] != "\r")
                lines[i] = indent + lines[i];
        }

        return string.Join("\n", lines);
    }

    /// <summary>A table with no header row still gets the delimiter under its first row or no reader parses it.</summary>
    private static string SerializeTable(Block table)
    {
        if (table.Children is not { Count: > 0 } rows)
            return string.Empty;

        var ordered = rows.OrderBy(r => r.Order).ToList();
        var width = ordered.Max(r => r.Children?.Count ?? 0);
        if (width == 0)
            return string.Empty;

        var sb = new System.Text.StringBuilder();
        for (var i = 0; i < ordered.Count; i++)
        {
            sb.Append(SerializeTableRow(ordered[i], width));
            sb.Append('\n');
            if (i == 0)
                sb.Append("| ").Append(string.Join(" | ", Enumerable.Repeat("---", width))).Append(" |\n");
        }

        return sb.ToString().TrimEnd('\n');
    }

    private static string SerializeTableRow(Block row, int width)
    {
        var cells = (row.Children ?? []).OrderBy(c => c.Order).ToList();
        var texts = new List<string>(width);
        for (var i = 0; i < width; i++)
        {
            var cell = i < cells.Count ? cells[i] : null;
            var text = cell == null ? string.Empty : InlineMarkdownSerializer.SerializeSpans(cell.Spans);
            // A pipe would end the cell and a newline would end the table.
            texts.Add(EscapeCellPipes(MarkdownHardBreak.ToTags(text)).Trim());
        }

        return "| " + string.Join(" | ", texts) + " |";
    }

    private static bool HasFenceClose(string[] lines, int from)
    {
        for (var j = from; j < lines.Length; j++)
            if (lines[j].Trim() == "$$") return true;
        return false;
    }

    private static readonly Regex CellPipeRegex = new(@"(\\*)\|", RegexOptions.Compiled);

    /// <summary>A pipe behind an odd backslash run is already escaped and is left alone.</summary>
    private static string EscapeCellPipes(string text) =>
        CellPipeRegex.Replace(text, m => m.Groups[1].Length % 2 == 1 ? m.Value : m.Groups[1].Value + "\\|");

    private static readonly Regex CalloutHeadPattern = new(@"^>\s*\[!([A-Za-z]+)(?:\s+([^\]]+))?\]\s?(.*)$");

    private static bool StartsCallout(string trimmed) => CalloutHeadPattern.IsMatch(trimmed);

    /// <summary>A paragraph of only EmptyParagraph is an empty Text block. Blocks with no blank line between them are read one per line as older builds wrote them.</summary>
    public static List<Block> Deserialize(string markdown)
    {
        if (string.IsNullOrWhiteSpace(markdown))
            return [];

        var lines = SplitLines(markdown);
        return Deserialize(lines, joinParagraphs: SeparatesBlocksWithBlankLines(lines));
    }

    /// <summary>Only consulted while a note has no blocks and read in the older one block per line form.</summary>
    public static List<Block> DeserializeStoredContent(string content) =>
        string.IsNullOrWhiteSpace(content) ? [] : Deserialize(SplitLines(content), joinParagraphs: false);

    private static string[] SplitLines(string markdown) =>
        markdown.Split(new[] { "\r\n", "\r", "\n" }, StringSplitOptions.None);

    private static List<Block> Deserialize(string[] lines, bool joinParagraphs)
    {
        var result = new List<Block>();
        var tags = InlineMarkdownParser.IndexHtmlTags(string.Join('\n', lines));
        var tables = new PipeTableReader(lines, tags);
        var i = 0;

        // A list line indented past the innermost open item becomes its child. Anything else closes them all.
        var open = new List<(int Indent, Block Item)>();
        void AddTop(Block block)
        {
            open.Clear();
            block.Order = result.Count;
            result.Add(block);
        }
        Block? AddListItem(Block item, int indent)
        {
            while (open.Count > 0 && open[^1].Indent >= indent)
                open.RemoveAt(open.Count - 1);
            var container = result;
            if (open.Count > 0)
                container = open[^1].Item.Children ??= new List<Block>();
            var previous = container.Count > 0 ? container[^1] : null;
            item.Order = container.Count;
            container.Add(item);
            open.Add((indent, item));
            return previous;
        }
        int? NumberedDepth(int indent)
        {
            for (var k = open.Count - 1; k >= 0; k--)
            {
                if (open[k].Indent < indent && open[k].Item.Type == BlockType.NumberedList)
                    return open[k].Indent;
            }
            return null;
        }

        // A trailing hard break pulls the next physical line into the same block.
        string WithContinuation(string text)
        {
            if (i + 1 >= lines.Length || !MarkdownHardBreak.EndsWithMarker(text))
                return text;

            var sb = new System.Text.StringBuilder(text);
            FoldContinuation(sb);
            return sb.ToString();
        }

        void FoldContinuation(System.Text.StringBuilder sb)
        {
            while (i + 1 < lines.Length && EndsWithMarker(sb))
            {
                i++;
                sb.Append('\n').Append(EscapeBlockStart(lines[i]));
            }
        }

        // A join that would not read as one paragraph is undone.
        string Paragraph(string text, int? numberedIndent = null)
        {
            var single = WithContinuation(text);
            var singleEnd = i;
            bool TakesNextLine() =>
                joinParagraphs
                && i + 1 < lines.Length
                && lines[i].Trim().Length > 0
                && !OpensBlock(lines, i + 1, numberedIndent is int depth && IndentWidth(lines[i + 1]) <= depth)
                && tables.Read(i + 1, out _) is null;

            if (!TakesNextLine() || !InlineMarkdownParser.ReadsAsOneParagraph(single))
                return single;

            var sb = new System.Text.StringBuilder(single);
            while (TakesNextLine())
            {
                i++;
                AppendSoftBreak(sb, lines[i]);
                FoldContinuation(sb);
            }

            var joined = sb.ToString();
            if (InlineMarkdownParser.ReadsAsOneParagraph(joined))
                return joined;

            i = singleEnd;
            return single;
        }

        while (i < lines.Length)
        {
            var line = lines[i];
            var indent = IndentWidth(line);
            var trimmed = line.TrimStart();

            if (joinParagraphs && trimmed.Length == 0)
            {
                i++;
                continue;
            }

            var bare = line.Trim();
            if (bare == "---" || ThematicBreakPattern.IsMatch(bare))
            {
                AddTop(CreateDivider(0));
                i++;
                continue;
            }

            // Without a closer below an opener is text or it would swallow every later line.
            if ((bare == "$$" && HasFenceClose(lines, i + 1)) || (bare.StartsWith("$$") && bare.EndsWith("$$") && bare.Length > 2))
            {
                if (bare == "$$")
                {
                    var eqContent = new System.Text.StringBuilder();
                    i++;
                    while (i < lines.Length)
                    {
                        if (lines[i].Trim() == "$$") { i++; break; }
                        if (eqContent.Length > 0) eqContent.AppendLine();
                        eqContent.Append(lines[i]);
                        i++;
                    }
                    var eqBlock = new Block
                    {
                        Id = Guid.NewGuid().ToString(),
                        Type = BlockType.Equation,
                        Order = 0
                    };
                    var latex = eqContent.ToString().Trim();
                    eqBlock.Payload = new EquationPayload(latex);
                    eqBlock.Spans = new List<InlineSpan> { InlineSpan.Plain(string.Empty) };
                    AddTop(eqBlock);
                }
                else
                {
                    var inner = bare[2..^2].Trim();
                    var eqBlock = new Block
                    {
                        Id = Guid.NewGuid().ToString(),
                        Type = BlockType.Equation,
                        Order = 0
                    };
                    eqBlock.Payload = new EquationPayload(inner);
                    eqBlock.Spans = new List<InlineSpan> { InlineSpan.Plain(string.Empty) };
                    AddTop(eqBlock);
                    i++;
                }
                continue;
            }

            var fence = CodeFenceOf(trimmed);
            if (fence is not null)
            {
                var fenceInfo = trimmed[fence.Length..].Trim();
                var isSketch = string.Equals(fenceInfo, "sketch", StringComparison.OrdinalIgnoreCase);
                var (language, caption) = CodeFenceInfo.Parse(fenceInfo);
                var codeContent = new System.Text.StringBuilder();
                i++;
                while (i < lines.Length)
                {
                    var codeLine = lines[i];
                    if (ClosesFence(codeLine, fence))
                    {
                        i++;
                        break;
                    }

                    if (codeContent.Length > 0) codeContent.AppendLine();
                    codeContent.Append(codeLine);
                    i++;
                }

                var source = codeContent.ToString();
                var codeBlock = new Block
                {
                    Id = Guid.NewGuid().ToString(),
                    Type = isSketch ? BlockType.Sketch : BlockType.Code,
                    Order = 0,
                    Spans = new List<InlineSpan> { new TextSpan(source, TextStyle.Default) },
                    Payload = isSketch ? new EmptyPayload() : new CodePayload(language, source, Caption: caption),
                    Meta = new Dictionary<string, object>()
                };
                AddTop(codeBlock);
                continue;
            }

            var pageRef = PageRefPattern.Match(trimmed);
            if (pageRef.Success)
            {
                var refId = pageRef.Groups[1].Value.Trim();
                var pageBlock = new Block
                {
                    Id = Guid.NewGuid().ToString(),
                    Type = BlockType.Page,
                    Order = 0,
                    Payload = new PagePayload(refId),
                    Spans = new List<InlineSpan> { InlineSpan.Plain(string.Empty) }
                };
                AddTop(pageBlock);
                i++;
                continue;
            }

            // An empty target still reads as an image block.
            var imageRef = ImageRefPattern.Match(trimmed);
            if (imageRef.Success)
            {
                var alt = UnescapeImageAlt(imageRef.Groups[1].Value);
                var imageBlock = new Block
                {
                    Id = Guid.NewGuid().ToString(),
                    Type = BlockType.Image,
                    Order = 0,
                    Payload = new ImagePayload(UnwrapImageTarget(imageRef.Groups[2].Value), alt),
                    Spans = new List<InlineSpan> { InlineSpan.Plain(alt) }
                };
                AddTop(imageBlock);
                i++;
                continue;
            }

            if (trimmed.StartsWith("#### ", StringComparison.Ordinal))
            {
                AddTop(CreateRichBlock(tags, BlockType.Heading4, WithContinuation(trimmed["#### ".Length..].Trim()), 0));
                i++;
                continue;
            }

            if (trimmed.StartsWith("### ", StringComparison.Ordinal))
            {
                AddTop(CreateRichBlock(tags, BlockType.Heading3, WithContinuation(trimmed["### ".Length..].Trim()), 0));
                i++;
                continue;
            }

            if (trimmed.StartsWith("## ", StringComparison.Ordinal))
            {
                AddTop(CreateRichBlock(tags, BlockType.Heading2, WithContinuation(trimmed["## ".Length..].Trim()), 0));
                i++;
                continue;
            }

            if (trimmed.StartsWith("# ", StringComparison.Ordinal))
            {
                AddTop(CreateRichBlock(tags, BlockType.Heading1, WithContinuation(trimmed["# ".Length..].Trim()), 0));
                i++;
                continue;
            }

            if (Regex.IsMatch(trimmed, @"^-\s*\[\s*[xX]\s*\]"))
            {
                var content = Regex.Replace(trimmed, @"^-\s*\[\s*[xX]\s*\]\s*", "", RegexOptions.None);
                var b = CreateRichBlock(tags, BlockType.Checklist, Paragraph(content, NumberedDepth(indent)), 0);
                b.Payload = new ChecklistPayload(true);
                AddListItem(b, indent);
                i++;
                continue;
            }

            if (Regex.IsMatch(trimmed, @"^-\s*\[\s*\]"))
            {
                var content = Regex.Replace(trimmed, @"^-\s*\[\s*\]\s*", "", RegexOptions.None);
                var b = CreateRichBlock(tags, BlockType.Checklist, Paragraph(content, NumberedDepth(indent)), 0);
                b.Payload = new ChecklistPayload(false);
                AddListItem(b, indent);
                i++;
                continue;
            }

            if (trimmed.StartsWith("- ", StringComparison.Ordinal))
            {
                AddListItem(CreateRichBlock(tags, BlockType.BulletList, Paragraph(trimmed["- ".Length..].TrimStart(), NumberedDepth(indent)), 0), indent);
                i++;
                continue;
            }

            var starOrPlusBullet = StarOrPlusBulletPattern.Match(trimmed);
            if (starOrPlusBullet.Success)
            {
                AddListItem(CreateRichBlock(tags, BlockType.BulletList, Paragraph(starOrPlusBullet.Groups[2].Value, NumberedDepth(indent)), 0), indent);
                i++;
                continue;
            }

            // Checked before the quote branch because that branch would swallow a callout.
            var calloutHead = CalloutHeadPattern.Match(trimmed);
            if (calloutHead.Success)
            {
                var calloutLines = new List<string> { calloutHead.Groups[3].Value.TrimStart() };
                i++;
                while (i < lines.Length)
                {
                    var nextTrimmed = lines[i].TrimStart();
                    // A second head starts its own callout so two callouts do not merge.
                    if (StartsCallout(nextTrimmed))
                        break;
                    if (nextTrimmed.StartsWith('>'))
                    {
                        calloutLines.Add(nextTrimmed[1..].TrimStart());
                        i++;
                    }
                    else
                    {
                        break;
                    }
                }

                var callout = CreateRichBlock(tags, BlockType.Callout, JoinQuoteLines(calloutLines, joinParagraphs, keepFirstLineApart: true), 0);
                callout.Payload = new CalloutPayload(
                    calloutHead.Groups[2].Value.Trim(),
                    calloutHead.Groups[1].Value.Trim().ToLowerInvariant());
                AddTop(callout);
                continue;
            }

            // The space after the marker is optional in CommonMark.
            if (trimmed.StartsWith('>'))
            {
                var firstLine = trimmed[1..].TrimStart();
                var quoteLines = new List<string> { firstLine };
                i++;
                while (i < lines.Length)
                {
                    var nextTrimmed = lines[i].TrimStart();
                    // A callout head after a quote starts a new block.
                    if (StartsCallout(nextTrimmed))
                        break;
                    if (nextTrimmed.StartsWith('>'))
                    {
                        quoteLines.Add(nextTrimmed[1..].TrimStart());
                        i++;
                    }
                    else
                    {
                        break;
                    }
                }

                AddTop(CreateRichBlock(tags, BlockType.Quote, JoinQuoteLines(quoteLines, joinParagraphs, keepFirstLineApart: false), 0));
                continue;
            }

            if (NumberedPattern.IsMatch(trimmed))
            {
                var content = Regex.Replace(trimmed, @"^[0-9]{1,9}[.)]\s*", "", RegexOptions.None);
                var m = Regex.Match(trimmed, @"^(\d+)[.)]\s");
                var n = m.Success && int.TryParse(m.Groups[1].Value, out var num) ? num : 1;
                var nb = CreateRichBlock(tags, BlockType.NumberedList, Paragraph(content, indent), 0);
                // Only the number that opens a run is stored and only when it is not 1.
                if (AddListItem(nb, indent)?.Type != BlockType.NumberedList && n != 1)
                    nb.Meta[NumberedListStart.Key] = n;
                i++;
                continue;
            }

            if (tables.Read(i, out var afterTable) is { } table)
            {
                AddTop(table);
                i = afterTable;
                continue;
            }

            // A pipe row stays its own line or a broken table folds into one paragraph.
            var paragraph = trimmed.StartsWith('|') ? WithContinuation(line) : Paragraph(line);
            if (joinParagraphs && i + 1 < lines.Length && SetextH1UnderlinePattern.IsMatch(lines[i + 1].Trim()))
            {
                i++;
                AddTop(CreateRichBlock(tags, BlockType.Heading1, paragraph.Trim(), 0));
            }
            else
            {
                AddTop(CreateRichBlock(tags, BlockType.Text, paragraph.Trim() == EmptyParagraph ? string.Empty : paragraph, 0));
            }

            i++;
        }

        return result;
    }

    /// <summary>A tab counts as four columns in CommonMark.</summary>
    private static int IndentWidth(string line)
    {
        var width = 0;
        foreach (var ch in line)
        {
            if (ch == ' ')
                width += 1;
            else if (ch == '\t')
                width += 4;
            else
                break;
        }

        return width;
    }

    private static Block CreateDivider(int order) =>
        new() { Id = Guid.NewGuid().ToString(), Type = BlockType.Divider, Order = order };

    private static Block CreateRichBlock(InlineMarkdownParser.HtmlTagIndex tags, BlockType type, string content, int order)
    {
        var b = new Block
        {
            Id = Guid.NewGuid().ToString(),
            Type = type,
            Order = order
        };
        if (type == BlockType.Divider)
            return b;
        b.Spans = InlineMarkdownParser.ToSpans(content ?? string.Empty, tags);
        if (type is BlockType.Heading1 or BlockType.Heading2 or BlockType.Heading3 or BlockType.Heading4)
            EnsureHeadingBold(b);
        return b;
    }

    private static void EnsureHeadingBold(Block b)
    {
        b.EnsureSpans();
        var list = new List<InlineSpan>();
        foreach (var s in b.Spans)
        {
            if (s is TextSpan t)
                list.Add(t with { Style = t.Style.WithSet(InlineFormatKind.Bold) });
            else
                list.Add(s);
        }

        b.Spans = InlineSpanFormatApplier.Normalize(list);
    }

    private static bool GetChecklistChecked(Block block)
    {
        if (block.Payload is ChecklistPayload cp)
            return cp.Checked;
        if (!block.Meta.TryGetValue("checked", out var v))
            return false;
        return v switch
        {
            bool b => b,
            JsonElement je when je.ValueKind is JsonValueKind.True => true,
            JsonElement je when je.ValueKind is JsonValueKind.False => false,
            _ => false
        };
    }

    private static string SerializeCodeFence(Block block)
    {
        string source;
        string lang;
        var caption = string.Empty;
        if (block.Payload is CodePayload cp)
        {
            lang = (cp.Language ?? string.Empty).Trim();
            source = cp.Source ?? string.Empty;
            caption = cp.Caption ?? string.Empty;
        }
        else
        {
            lang = string.Empty;
            source = block.Content ?? string.Empty;
        }

        var fence = FenceFor(source);
        return fence + CodeFenceInfo.Format(lang, caption) + "\n" + source + "\n" + fence;
    }

    /// <summary>Longer than any backtick run in the source so no line inside closes it.</summary>
    private static string FenceFor(string source)
    {
        var longest = 0;
        var run = 0;
        foreach (var ch in source)
        {
            run = ch == '`' ? run + 1 : 0;
            longest = Math.Max(longest, run);
        }

        return new string('`', Math.Max(3, longest + 1));
    }

    /// <summary>A literal EmptyParagraph in the text is escaped so it reads back as text.</summary>
    private static string SerializeParagraph(string body)
    {
        var trimmed = body.Trim();
        if (trimmed.Length == 0)
            return EmptyParagraph;
        return trimmed == EmptyParagraph ? body.Replace(EmptyParagraph, "\\" + EmptyParagraph, StringComparison.Ordinal) : body;
    }

    private static string SerializeCallout(Block block, string body)
    {
        var payload = block.Payload as CalloutPayload;
        var tone = string.IsNullOrWhiteSpace(payload?.Tone) ? "note" : payload!.Tone.Trim();
        var emoji = (payload?.Emoji ?? string.Empty).Trim();
        var head = "> [!" + tone + (emoji.Length == 0 ? "]" : " " + emoji + "]");
        return body.Length == 0 ? head : head + " " + body.Replace("\n", "\n> ", StringComparison.Ordinal);
    }

    private static string SerializeSketchFence(Block block)
    {
        var source = block.Content ?? string.Empty;
        var fence = FenceFor(source);
        return fence + "sketch\n" + source + "\n" + fence;
    }

    private static string GetEquationLatex(Block block)
    {
        if (block.Payload is EquationPayload ep)
            return ep.Latex;
        if (!block.Meta.TryGetValue("equationLatex", out var v) || v == null)
            return string.Empty;
        return v switch
        {
            string s => s,
            JsonElement je when je.ValueKind == JsonValueKind.String => je.GetString() ?? string.Empty,
            _ => v.ToString() ?? string.Empty
        };
    }

    /// <summary>Markdown does not store local image bytes or the width and alignment.</summary>
    private static string GetImagePath(Block block) =>
        block.Payload is ImagePayload p && p.Path.Length > 0 ? p.Path : ReadMetaString(block, "imagePath");

    private static string GetImageAlt(Block block) =>
        block.Payload is ImagePayload p && p.Alt.Length > 0 ? p.Alt : ReadMetaString(block, "imageAlt");

    private static string ReadMetaString(Block block, string key)
    {
        if (!block.Meta.TryGetValue(key, out var v) || v == null)
            return string.Empty;
        return v switch
        {
            string s => s,
            JsonElement je when je.ValueKind == JsonValueKind.String => je.GetString() ?? string.Empty,
            _ => v.ToString() ?? string.Empty
        };
    }

    /// <summary>Line breaks become spaces so the image reference stays on one line.</summary>
    private static string EscapeImageAlt(string alt) =>
        alt.Replace("\\", "\\\\", StringComparison.Ordinal)
           .Replace("]", "\\]", StringComparison.Ordinal)
           .Replace("\r\n", " ", StringComparison.Ordinal)
           .Replace("\r", " ", StringComparison.Ordinal)
           .Replace("\n", " ", StringComparison.Ordinal);

    private static string UnescapeImageAlt(string alt) =>
        alt.Replace("\\]", "]", StringComparison.Ordinal)
           .Replace("\\\\", "\\", StringComparison.Ordinal);

    /// <summary>Angle brackets are stripped in the same way as the editor's own reader.</summary>
    private static string UnwrapImageTarget(string raw)
    {
        var trimmed = raw.Trim();
        return trimmed.Length >= 2 && trimmed[0] == '<' && trimmed[^1] == '>' ? trimmed[1..^1].Trim() : trimmed;
    }
}

