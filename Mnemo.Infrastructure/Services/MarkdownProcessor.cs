using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using Mnemo.Core.Models.Markdown;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services;

public class MarkdownProcessor : IMarkdownProcessor
{
    private static readonly Regex DisplayMathRegex = new(@"\$\$(.+?)\$\$", RegexOptions.Compiled | RegexOptions.Singleline);
    private static readonly Regex InlineMathRegex = new(@"\$(.+?)\$", RegexOptions.Compiled);
    // Avoids markdown links by ensuring ] is not followed by (
    private static readonly Regex BracketMathRegex = new(@"\[((?:[^\]]|\\\])+)\](?!\()", RegexOptions.Compiled);
    private static readonly Regex HighlightRegex = new(@"==(.+?)==", RegexOptions.Compiled);
    private static readonly Regex StrikethroughRegex = new(@"~~(.+?)~~", RegexOptions.Compiled);
    private static readonly Regex SubscriptRegex = new(@"_(\{[^}]+?\}|\w)", RegexOptions.Compiled);
    private static readonly Regex SuperscriptRegex = new(@"\^(\{[^}]+?\}|\w)", RegexOptions.Compiled);
    private static readonly Regex TildeSubscriptRegex = new(@"~([^~]+)~", RegexOptions.Compiled);
    private static readonly Regex CaretSuperscriptRegex = new(@"\^([^^\s]+)\^", RegexOptions.Compiled);

    public (string ProcessedSource, Dictionary<string, MarkdownSpecialInline> SpecialInlines) ExtractSpecialInlines(string source)
    {
        var inlines = new Dictionary<string, MarkdownSpecialInline>();
        var counter = 0;

        // Extract display math $$...$$ first (must be before inline math)
        var processed = DisplayMathRegex.Replace(source, match =>
        {
            var key = $"ⓈⓅⒺⒸⒾⒶⓁ{counter++}Ⓢ";
            inlines[key] = new MarkdownSpecialInline(match.Groups[1].Value.Trim(), MarkdownInlineType.DisplayMath);
            return key;
        });

        processed = InlineMathRegex.Replace(processed, match =>
        {
            var key = $"ⓈⓅⒺⒸⒾⒶⓁ{counter++}Ⓢ";
            inlines[key] = new MarkdownSpecialInline(match.Groups[1].Value.Trim(), MarkdownInlineType.InlineMath);
            return key;
        });

        // Avoids conflicts with markdown links [text](url)
        processed = BracketMathRegex.Replace(processed, match =>
        {
            var content = match.Groups[1].Value.Trim();
            if (content.Contains('\\'))
            {
                var key = $"ⓈⓅⒺⒸⒾⒶⓁ{counter++}Ⓢ";
                inlines[key] = new MarkdownSpecialInline(content, MarkdownInlineType.InlineMath);
                return key;
            }
            return match.Value;
        });

        processed = HighlightRegex.Replace(processed, match =>
        {
            var key = $"ⓈⓅⒺⒸⒾⒶⓁ{counter++}Ⓢ";
            inlines[key] = new MarkdownSpecialInline(match.Groups[1].Value, MarkdownInlineType.Highlight);
            return key;
        });

        // Extract strikethrough ~~...~~ (must run before tilde subscript)
        processed = StrikethroughRegex.Replace(processed, match =>
        {
            var key = $"ⓈⓅⒺⒸⒾⒶⓁ{counter++}Ⓢ";
            inlines[key] = new MarkdownSpecialInline(match.Groups[1].Value, MarkdownInlineType.Strikethrough);
            return key;
        });

        // Extract caret superscript ^...^ (must run before LaTeX superscript)
        processed = CaretSuperscriptRegex.Replace(processed, match =>
        {
            var key = $"ⓈⓅⒺⒸⒾⒶⓁ{counter++}Ⓢ";
            inlines[key] = new MarkdownSpecialInline(match.Groups[1].Value, MarkdownInlineType.Superscript);
            return key;
        });

        processed = SuperscriptRegex.Replace(processed, match =>
        {
            var key = $"ⓈⓅⒺⒸⒾⒶⓁ{counter++}Ⓢ";
            var content = match.Groups[1].Value;
            if (content.StartsWith("{") && content.EndsWith("}"))
                content = content.Substring(1, content.Length - 2);
            inlines[key] = new MarkdownSpecialInline(content, MarkdownInlineType.Superscript);
            return key;
        });

        processed = TildeSubscriptRegex.Replace(processed, match =>
        {
            var key = $"ⓈⓅⒺⒸⒾⒶⓁ{counter++}Ⓢ";
            inlines[key] = new MarkdownSpecialInline(match.Groups[1].Value, MarkdownInlineType.Subscript);
            return key;
        });

        processed = SubscriptRegex.Replace(processed, match =>
        {
            var key = $"ⓈⓅⒺⒸⒾⒶⓁ{counter++}Ⓢ";
            var content = match.Groups[1].Value;
            if (content.StartsWith("{") && content.EndsWith("}"))
                content = content.Substring(1, content.Length - 2);
            inlines[key] = new MarkdownSpecialInline(content, MarkdownInlineType.Subscript);
            return key;
        });

        return (processed, inlines);
    }
}




