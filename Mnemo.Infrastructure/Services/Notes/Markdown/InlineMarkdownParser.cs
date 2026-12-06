using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;
using Markdig;
using Markdig.Extensions.Mathematics;
using Markdig.Extensions.Tables;
using Markdig.Syntax;
using Markdig.Syntax.Inlines;
using Mnemo.Core.Formatting;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Markdown;

public static class InlineMarkdownParser
{
    private static readonly Regex FractionTokenRegex = new(
        @"\\(\d+)/(\d+)",
        RegexOptions.CultureInvariant | RegexOptions.Compiled);

    private static readonly Regex LineBreakTagRegex = new(
        @"^<br\s*/?>$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Compiled);

    private static readonly MarkdownPipeline Pipeline = BuildPipeline();

    private static readonly Regex TagTokenRegex = new(
        @"<(/?)([A-Za-z][A-Za-z0-9-]*)(?=[\s/>])",
        RegexOptions.CultureInvariant | RegexOptions.Compiled);

    private static readonly Regex TagHeadRegex = new(
        @"^<(/?)([A-Za-z][A-Za-z0-9-]*)",
        RegexOptions.CultureInvariant | RegexOptions.Compiled);

    private static readonly HashSet<string> VoidTags = new(StringComparer.Ordinal)
    {
        "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr",
    };

    /// <summary>Tag names opened and closed anywhere in one document, since its blocks are parsed one at a time.</summary>
    internal sealed record HtmlTagIndex(IReadOnlySet<string> Opened, IReadOnlySet<string> Closed);

    internal static HtmlTagIndex IndexHtmlTags(string markdown)
    {
        var opened = new HashSet<string>(StringComparer.Ordinal);
        var closed = new HashSet<string>(StringComparer.Ordinal);
        foreach (Match match in TagTokenRegex.Matches(markdown))
            (match.Groups[1].Length > 0 ? closed : opened).Add(match.Groups[2].Value.ToLowerInvariant());
        return new HtmlTagIndex(opened, closed);
    }

    // CommonMark reads the <T> of List<T> as a tag. A tag with no partner anywhere in the document stays text.
    private static bool ReadsAsHtml(string tag, HtmlTagIndex tags)
    {
        var head = TagHeadRegex.Match(tag);
        if (!head.Success)
            return true;
        var name = head.Groups[2].Value.ToLowerInvariant();
        if (head.Groups[1].Length > 0)
            return tags.Opened.Contains(name);
        return VoidTags.Contains(name) || tag.EndsWith("/>", StringComparison.Ordinal) || tags.Closed.Contains(name);
    }

    /// <summary>Tables are removed so a pipe stays a literal character.</summary>
    private static MarkdownPipeline BuildPipeline()
    {
        var builder = new MarkdownPipelineBuilder().UseAdvancedExtensions();
        builder.Extensions.RemoveAll(extension => extension is PipeTableExtension or GridTableExtension);
        return builder.Build();
    }

    public static List<InlineSpan> ToSpans(string? markdown) => ToSpans(markdown, null);

    internal static List<InlineSpan> ToSpans(string? markdown, HtmlTagIndex? tags)
    {
        if (string.IsNullOrEmpty(markdown))
            return new List<InlineSpan> { InlineSpan.Plain(string.Empty) };

        // CommonMark reads a trailing hard break as a literal backslash so trailing breaks are split off first.
        var text = MarkdownHardBreak.SplitTrailing(markdown, out var trailingBreaks);
        tags ??= IndexHtmlTags(text);
        var doc = global::Markdig.Markdown.Parse(text, Pipeline);
        var spans = new List<InlineSpan>();
        var firstBlock = true;
        foreach (var block in doc)
        {
            // Markdig adds a group of link definitions for heading anchors that would leave a stray line break.
            if (block is LinkReferenceDefinitionGroup)
                continue;
            if (!firstBlock)
                spans.Add(InlineSpan.Plain("\n"));
            firstBlock = false;
            AppendBlock(block, spans, tags);
        }

        if (trailingBreaks > 0)
            spans.Add(InlineSpan.Plain(new string('\n', trailingBreaks)));

        var normalized = InlineSpanFormatApplier.Normalize(spans);
        if (normalized.Count == 0)
            normalized.Add(InlineSpan.Plain(string.Empty));
        return normalized;
    }

    internal static bool ReadsAsOneParagraph(string markdown)
    {
        var doc = global::Markdig.Markdown.Parse(MarkdownHardBreak.SplitTrailing(markdown, out _), Pipeline);
        return doc.Count == 1 && doc[0] is ParagraphBlock;
    }

    /// <summary>Raw HTML keeps its text and containers keep their children's text so no prose is dropped.</summary>
    private static void AppendBlock(Markdig.Syntax.Block block, List<InlineSpan> spans, HtmlTagIndex tags)
    {
        switch (block)
        {
            case ParagraphBlock paragraph:
                VisitInlines(paragraph.Inline, TextStyle.Default, spans, tags);
                break;
            case HeadingBlock heading:
                VisitInlines(heading.Inline, TextStyle.Default, spans, tags);
                break;
            case ThematicBreakBlock:
                break;
            case HtmlBlock html:
                var text = HtmlText(LinesToString(html.Lines));
                if (text.Length > 0)
                    spans.Add(new TextSpan(text, TextStyle.Default));
                break;
            case CodeBlock code:
                spans.Add(new TextSpan(LinesToString(code.Lines), TextStyle.Default));
                break;
            case ContainerBlock container:
                AppendBlockContainer(container, spans, tags);
                break;
            case LeafBlock { Inline: { } leafInline }:
                VisitInlines(leafInline, TextStyle.Default, spans, tags);
                break;
        }
    }

    private static void AppendBlockContainer(ContainerBlock container, List<InlineSpan> spans, HtmlTagIndex tags)
    {
        var first = true;
        foreach (var child in container)
        {
            if (child is LinkReferenceDefinitionGroup)
                continue;
            if (!first)
                spans.Add(InlineSpan.Plain("\n"));
            first = false;
            AppendBlock(child, spans, tags);
        }
    }

    /// <summary>An unclosed comment or script runs to the end of the text.</summary>
    private static readonly Regex HtmlHiddenRegex = new(
        @"<!--.*?(-->|$)|<(script|style)\b.*?(</\2\s*>|$)",
        RegexOptions.Singleline | RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex HtmlTagRegex = new(@"<(?:""[^""]*""|'[^']*'|[^'"">])*>", RegexOptions.Compiled);

    private static string HtmlText(string html)
    {
        var stripped = System.Net.WebUtility.HtmlDecode(HtmlTagRegex.Replace(HtmlHiddenRegex.Replace(html, string.Empty), string.Empty));
        var lines = new List<string>();
        foreach (var line in stripped.Split('\n'))
        {
            var trimmed = line.Trim();
            if (trimmed.Length > 0)
                lines.Add(trimmed);
        }

        return string.Join("\n", lines);
    }

    private static void VisitInlines(Inline? inline, TextStyle style, List<InlineSpan> spans, HtmlTagIndex tags)
    {
        if (inline == null) return;

        switch (inline)
        {
            case LiteralInline literal:
                if (literal.Content.Length > 0)
                    AppendLiteralWithFractions(literal.Content.ToString(), style, spans);
                break;

            case CodeInline code:
                spans.Add(new TextSpan(code.Content, style.WithSet(InlineFormatKind.Code)));
                break;

            case EmphasisInline emphasis:
                VisitEmphasis(emphasis, style, spans, tags);
                break;

            case LineBreakInline:
                spans.Add(new TextSpan("\n", style));
                break;

            case LinkInline link:
            {
                var href = link.Url ?? string.Empty;
                var linkedStyle = string.IsNullOrEmpty(href)
                    ? style
                    : style.WithSet(InlineFormatKind.Link, InlineAutoLink.NormalizeUrl(href));
                foreach (var c in link)
                    VisitInlines(c, linkedStyle, spans, tags);
                break;
            }

            case AutolinkInline auto:
            {
                var raw = auto.Url ?? string.Empty;
                var href = InlineAutoLink.NormalizeUrl(raw);
                spans.Add(new TextSpan(raw, style.WithSet(InlineFormatKind.Link, href)));
                break;
            }

            case MathInline math:
            {
                var latex = math.Content.ToString().Trim();
                if (!string.IsNullOrEmpty(latex))
                    spans.Add(new EquationSpan(latex));
                break;
            }

            case HtmlInline html:
                if (!ReadsAsHtml(html.Tag, tags))
                    AppendLiteralWithFractions(html.Tag, style, spans);
                else if (LineBreakTagRegex.IsMatch(html.Tag))
                    spans.Add(new TextSpan("\n", style));
                break;

            case ContainerInline container:
                foreach (var c in container)
                    VisitInlines(c, style, spans, tags);
                break;
        }
    }

    private static string LinesToString(Markdig.Helpers.StringLineGroup lines)
    {
        var sb = new StringBuilder();
        var i = 0;
        foreach (var line in lines)
        {
            if (i++ > 0) sb.AppendLine();
            sb.Append(line.ToString());
        }
        return sb.ToString();
    }

    private static void VisitEmphasis(EmphasisInline emphasis, TextStyle style, List<InlineSpan> spans, HtmlTagIndex tags)
    {
        var next = emphasis.DelimiterChar switch
        {
            '~' when emphasis.DelimiterCount >= 2 => style with { Strikethrough = true },
            '*' or '_' => emphasis.DelimiterCount switch
            {
                >= 3 => style with { Bold = true, Italic = true },
                2 => style with { Bold = true },
                _ => style with { Italic = true }
            },
            _ => style
        };

        foreach (var c in emphasis)
            VisitInlines(c, next, spans, tags);
    }

    private static void AppendLiteralWithFractions(string text, TextStyle style, List<InlineSpan> spans)
    {
        var pos = 0;
        foreach (Match m in FractionTokenRegex.Matches(text))
        {
            if (!m.Success)
                continue;

            if (m.Index > pos)
                spans.Add(new TextSpan(text[pos..m.Index], style));

            if (int.TryParse(m.Groups[1].Value, out var num)
                && int.TryParse(m.Groups[2].Value, out var den)
                && den > 0)
            {
                spans.Add(new FractionSpan(num, den, style));
            }
            else
            {
                spans.Add(new TextSpan(m.Value, style));
            }

            pos = m.Index + m.Length;
        }

        if (pos < text.Length)
            spans.Add(new TextSpan(text[pos..], style));
    }
}
