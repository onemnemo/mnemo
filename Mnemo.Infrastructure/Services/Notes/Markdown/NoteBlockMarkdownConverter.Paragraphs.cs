using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Markdown;

public static partial class NoteBlockMarkdownConverter
{
    /// <summary>A blank line only separates blocks so an empty Text block needs a visible body.</summary>
    internal const string EmptyParagraph = "&nbsp;";

    private static readonly Regex PageRefPattern = new(@"^\[\[page:([^\]]*)\]\]\s*$", RegexOptions.Compiled);
    private static readonly Regex ImageRefPattern = new(@"^!\[([^\]]*)\]\(([^)]*)\)\s*$", RegexOptions.Compiled);
    private static readonly Regex ChecklistPattern = new(@"^-\s*\[\s*[xX]?\s*\]", RegexOptions.Compiled);
    private static readonly Regex StarOrPlusBulletPattern = new(@"^(\*|\+)\s+(.*)$", RegexOptions.Compiled);
    private static readonly Regex NumberedPattern = new(@"^[0-9]{1,9}[.)]\s", RegexOptions.Compiled);

    /// <summary>CommonMark lets only a list starting at 1 interrupt a paragraph.</summary>
    private static readonly Regex InterruptingNumberedPattern = new(@"^0{0,8}1[.)]\s", RegexOptions.Compiled);

    private static readonly Regex ThematicBreakPattern = new(@"^([-*_])(\s*\1){2,}\s*$", RegexOptions.Compiled);
    private static readonly Regex SetextH1UnderlinePattern = new(@"^=+$", RegexOptions.Compiled);

    private static readonly Regex HeadingStartPattern = new(@"^#{1,6}(\s|$)", RegexOptions.Compiled);

    /// <summary>Only these HTML block starts may interrupt a paragraph.</summary>
    private const string HtmlBlockStart =
        @"<(?:(?:script|pre|style|textarea)\b|!--|\?|![A-Za-z]|!\[CDATA\[|/?(?:address|article|aside|blockquote|body|center|details|dialog|dir|div|dl|dd|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|html|iframe|legend|li|main|menu|nav|ol|p|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)(?:\s|/?>|$))";

    private static readonly Regex HtmlBlockStartPattern = new("^" + HtmlBlockStart, RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex MarkdigBlockStartPattern = new(
        @"^(#{1,6}(\s|$)|=+\s*$|-+\s*$|([-*_])(\s*\3){2,}\s*$|[-+*](\s|$)|[0-9]{1,9}[.)](\s|$)|>|```|~~~|\$\$|[:~]\s|\[\^|\*\[|:::|\^\^|" + HtmlBlockStart + ")",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static bool IsListItem(BlockType type) =>
        type is BlockType.BulletList or BlockType.NumberedList or BlockType.Checklist;

    /// <summary>A single newline only goes between list items to keep a list tight. Columns flatten because markdown has no column syntax.</summary>
    private static string JoinBlocks(IEnumerable<Block> blocks)
    {
        var sb = new StringBuilder();
        Block? previous = null;
        var run = new ListRun();
        foreach (var block in Flatten(blocks))
        {
            var text = SerializeBlock(block, run.Next(block), 0);
            if (text.Length == 0)
                continue;
            if (previous is not null)
            {
                sb.AppendLine();
                if (!(IsListItem(previous.Type) && IsListItem(block.Type)) || run.OpensPastOne)
                    sb.AppendLine();
            }

            sb.Append(text);
            previous = block;
        }

        return sb.ToString();
    }

    /// <summary>Any block other than a numbered item ends the run.</summary>
    private sealed class ListRun(int listDepth = 0)
    {
        private int? _count;

        /// <summary>A number other than 1 needs a blank line above it because only 1 interrupts a paragraph.</summary>
        public bool OpensPastOne { get; private set; }

        /// <summary>0 for anything not numbered.</summary>
        public int Next(Block block)
        {
            OpensPastOne = false;
            if (block.Type != BlockType.NumberedList)
            {
                _count = null;
                return 0;
            }
            if (_count is int count)
                return (_count = count + 1).Value;
            var start = NumberedListStart.Of(block, listDepth);
            _count = start;
            OpensPastOne = start != 1;
            return start;
        }
    }

    /// <summary>Older or malformed data may hold a block directly in a cell slot and it stands for itself.</summary>
    private static IEnumerable<Block> Flatten(IEnumerable<Block> blocks)
    {
        foreach (var block in blocks.OrderBy(b => b.Order))
        {
            if (block.Type is BlockType.TwoColumn or BlockType.ColumnGroup)
            {
                foreach (var inner in Flatten(block.Children ?? []))
                    yield return inner;
            }
            else
            {
                yield return block;
            }
        }
    }

    /// <summary>Blank lines inside a fence do not count. A file without any is read one line per block.</summary>
    private static bool SeparatesBlocksWithBlankLines(string[] lines)
    {
        var seenContent = false;
        var pendingBlank = false;
        for (var j = 0; j < lines.Length; j++)
        {
            var bare = lines[j].Trim();
            if (bare.Length == 0)
            {
                pendingBlank = seenContent;
                continue;
            }

            if (pendingBlank)
                return true;
            seenContent = true;

            var fence = CodeFenceOf(lines[j].TrimStart());
            if (fence is not null)
                j = SkipFence(lines, j, l => ClosesFence(l, fence));
            else if (bare == "$$" && HasFenceClose(lines, j + 1))
                j = SkipFence(lines, j, l => l.Trim() == "$$");
        }

        return false;
    }

    private static string? CodeFenceOf(string trimmed)
    {
        if (trimmed.Length < 3 || trimmed[0] is not ('`' or '~'))
            return null;
        var run = 0;
        while (run < trimmed.Length && trimmed[run] == trimmed[0])
            run++;
        return run >= 3 ? trimmed[..run] : null;
    }

    /// <summary>Only a run of the same character at least as long closes it.</summary>
    private static bool ClosesFence(string line, string fence)
    {
        var bare = line.Trim();
        return bare.Length >= fence.Length && bare.All(c => c == fence[0]);
    }

    private static int SkipFence(string[] lines, int open, Func<string, bool> closes)
    {
        for (var j = open + 1; j < lines.Length; j++)
            if (closes(lines[j])) return j;
        return lines.Length;
    }

    /// <summary>After prose only an item numbered 1 opens a list so a wrapped year stays in its sentence.</summary>
    private static bool OpensBlock(string[] lines, int index, bool anyNumberOpens) =>
        OpensBlock(lines[index], () => HasFenceClose(lines, index + 1), anyNumberOpens);

    private static bool OpensBlock(string line, Func<bool> mathFenceCloses, bool anyNumberOpens)
    {
        var trimmed = line.TrimStart();
        var bare = line.Trim();
        if (bare.Length == 0)
            return true;
        if (CodeFenceOf(trimmed) is not null || trimmed.StartsWith('>') || trimmed.StartsWith('|'))
            return true;
        if (trimmed.StartsWith(":::", StringComparison.Ordinal) || trimmed.StartsWith("^^^", StringComparison.Ordinal))
            return true;
        if ((bare == "$$" && mathFenceCloses()) || (bare.StartsWith("$$", StringComparison.Ordinal) && bare.EndsWith("$$", StringComparison.Ordinal) && bare.Length > 2))
            return true;
        if (SetextH1UnderlinePattern.IsMatch(bare) || bare.Trim('-').Length == 0 || ThematicBreakPattern.IsMatch(bare))
            return true;
        if (NumberedPattern.IsMatch(trimmed))
            return anyNumberOpens || InterruptingNumberedPattern.IsMatch(trimmed);
        return trimmed.StartsWith("- ", StringComparison.Ordinal)
            || HeadingStartPattern.IsMatch(trimmed)
            || ChecklistPattern.IsMatch(trimmed)
            || StarOrPlusBulletPattern.IsMatch(trimmed)
            || HtmlBlockStartPattern.IsMatch(trimmed)
            || PageRefPattern.IsMatch(trimmed)
            || ImageRefPattern.IsMatch(trimmed);
    }

    /// <summary>Only hand-written markdown needs this because the writer escapes these itself.</summary>
    private static string EscapeBlockStart(string line)
    {
        var trimmed = line.TrimStart();
        if (!MarkdigBlockStartPattern.IsMatch(trimmed))
            return line;

        var lead = line[..(line.Length - trimmed.Length)];
        var digits = 0;
        while (digits < trimmed.Length && char.IsAsciiDigit(trimmed[digits]))
            digits++;
        return digits > 0
            ? lead + trimmed[..digits] + "\\" + trimmed[digits..]
            : lead + "\\" + trimmed;
    }

    /// <summary>Two trailing spaces make a hard break because otherwise the break renders as a space.</summary>
    private static string JoinSoftBreak(string text, string next)
    {
        var sb = new StringBuilder(text);
        AppendSoftBreak(sb, next);
        return sb.ToString();
    }

    /// <summary><see cref="JoinSoftBreak"/> works in place so a long paragraph is built once.</summary>
    private static void AppendSoftBreak(StringBuilder sb, string next)
    {
        var hard = sb.Length >= 2 && sb[^1] == ' ' && sb[^2] == ' ';
        var end = sb.Length;
        while (end > 0 && sb[end - 1] is ' ' or '\t')
            end--;
        sb.Length = end;

        next = next.TrimStart();
        if (hard)
            sb.Append(MarkdownHardBreak.Marker).Append(EscapeBlockStart(next));
        else
            sb.Append(' ').Append(next);
    }

    private static bool EndsWithMarker(StringBuilder sb)
    {
        var run = 0;
        for (var k = sb.Length - 1; k >= 0 && sb[k] == '\\'; k--)
            run++;
        return run % 2 == 1;
    }

    /// <summary>Only prose lines join as soft breaks. Anything else keeps its line break for the parser.</summary>
    private static string JoinQuoteLines(List<string> quoteLines, bool softBreaks, bool keepFirstLineApart)
    {
        var text = new StringBuilder(quoteLines[0]);
        for (var k = 1; k < quoteLines.Count; k++)
        {
            var previous = quoteLines[k - 1];
            var line = quoteLines[k];
            var afterBreak = EndsWithMarker(text);
            var soft = softBreaks
                && !(keepFirstLineApart && k == 1)
                && !afterBreak
                && !OpensBlock(previous, () => true, anyNumberOpens: true)
                && !OpensBlock(line, () => true, anyNumberOpens: false)
                && InlineMarkdownParser.ReadsAsOneParagraph(JoinSoftBreak(previous, line));
            if (soft)
                AppendSoftBreak(text, line);
            else
                text.Append('\n').Append(afterBreak ? EscapeBlockStart(line) : line);
        }

        return text.ToString();
    }
}
