using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards.Generation;

/// <summary>The web editor keeps a matching copy. The two must agree.</summary>
public static class FlashcardGeneration
{
    public const string ClozePlaceholder = "[…]";

    /// <summary>Refusing the start of the next deletion stops a half typed marker swallowing the one after it.</summary>
    private const string ClozeBody = @"(?:(?!\r?\n\r?\n|\{\{c\d+::)[\s\S])+?";

    private static readonly Regex ClozePattern = new(
        @"\{\{c(\d+)::(" + ClozeBody + @")(?:::(" + ClozeBody + @"))?\}\}", RegexOptions.Compiled);

    private static readonly Regex FieldPattern = new(
        @"\{\{([^{}]+)\}\}", RegexOptions.Compiled);

    private static readonly Regex BlankRunPattern = new(@"\n{3,}", RegexOptions.Compiled);

    /// <summary>A number too large to parse is ignored because it came from typed text.</summary>
    public static IReadOnlyList<int> ClozeOrdinals(string? text)
    {
        if (string.IsNullOrEmpty(text))
            return [];

        var found = new SortedSet<int>();
        foreach (Match match in ClozePattern.Matches(text))
        {
            if (int.TryParse(match.Groups[1].Value, out var ordinal))
                found.Add(ordinal);
        }

        return [.. found];
    }

    /// <summary>A ::hint is shown in place of the placeholder where one was written.</summary>
    public static string MaskCloze(string? text, int ordinal, bool reveal)
    {
        if (string.IsNullOrEmpty(text))
            return string.Empty;

        return ClozePattern.Replace(text, match =>
        {
            var answer = match.Groups[2].Value;
            if (!int.TryParse(match.Groups[1].Value, out var n) || n != ordinal || reveal)
                return answer;

            var hint = match.Groups[3];
            return hint.Success ? $"[{hint.Value}]" : ClozePlaceholder;
        });
    }

    public static IReadOnlyList<string> FieldsUsed(string? template)
    {
        if (string.IsNullOrEmpty(template))
            return [];

        return [.. FieldPattern.Matches(template).Select(m => m.Groups[1].Value.Trim())];
    }

    /// <summary>A marker for a missing field is dropped with its blank line rather than printed.</summary>
    public static string RenderSide(string? template, FlashcardCardType type, FlashcardFact fact)
    {
        ArgumentNullException.ThrowIfNull(type);
        ArgumentNullException.ThrowIfNull(fact);
        if (string.IsNullOrEmpty(template))
            return string.Empty;

        var byName = FieldIdsByName(type);
        var substituted = FieldPattern.Replace(template, match =>
        {
            var name = match.Groups[1].Value.Trim();
            return byName.TryGetValue(name, out var id) ? fact.Value(id).Trim() : string.Empty;
        });

        return BlankRunPattern.Replace(substituted, "\n\n").Trim();
    }

    public static IReadOnlyList<FlashcardGeneratedCard> Generate(FlashcardCardType type, FlashcardFact fact)
    {
        ArgumentNullException.ThrowIfNull(type);
        ArgumentNullException.ThrowIfNull(fact);

        var source = type.EffectiveGenerateFrom;

        if (string.Equals(type.Generator, FlashcardGenerators.Cloze, StringComparison.Ordinal))
            return GenerateCloze(type, fact, source);

        if (string.Equals(type.Generator, FlashcardGenerators.Occlusion, StringComparison.Ordinal))
            return FlashcardOcclusionGeneration.Generate(fact);

        return
        [
            .. type.Layouts
                .Where(layout => Filled(fact, layout.Requires))
                .Select(layout => new FlashcardGeneratedCard(
                    Key: layout.Id,
                    LayoutName: layout.Name,
                    Front: RenderSide(layout.Front, type, fact),
                    Back: RenderSide(layout.Back, type, fact),
                    FrontMedia: MediaFor(layout.Front, type, fact),
                    BackMedia: MediaFor(layout.Back, type, fact)))
        ];
    }

    public static IReadOnlyList<FlashcardDormantLayout> Dormant(FlashcardCardType type, FlashcardFact fact)
    {
        ArgumentNullException.ThrowIfNull(type);
        ArgumentNullException.ThrowIfNull(fact);
        if (!string.IsNullOrEmpty(type.Generator))
            return [];

        return
        [
            .. type.Layouts
                .Where(layout => !Filled(fact, layout.Requires))
                .Select(layout => new FlashcardDormantLayout(
                    layout,
                    type.Fields.FirstOrDefault(f => string.Equals(f.Id, layout.Requires, StringComparison.Ordinal))?.Name ?? string.Empty))
        ];
    }

    public static string ClozeKey(int ordinal) => $"c{ordinal}";

    public static int? ClozeOrdinalFromKey(string? key) =>
        key is { Length: > 1 } && key[0] == 'c' && int.TryParse(key[1..], out var ordinal)
            ? ordinal
            : null;

    private static IReadOnlyList<FlashcardGeneratedCard> GenerateCloze(
        FlashcardCardType type, FlashcardFact fact, string source)
    {
        var text = fact.Value(source);
        var extra = type.Fields.FirstOrDefault(f => !string.Equals(f.Id, source, StringComparison.Ordinal));
        var tail = extra is null ? string.Empty : fact.Value(extra.Id).Trim();
        var extraMedia = extra is null ? [] : fact.MediaOn(extra.Id);

        return
        [
            .. ClozeOrdinals(text).Select(ordinal => new FlashcardGeneratedCard(
                Key: ClozeKey(ordinal),
                LayoutName: null,
                Front: MaskCloze(text, ordinal, reveal: false),
                Back: JoinParagraphs([MaskCloze(text, ordinal, reveal: true), tail]),
                FrontMedia: fact.MediaOn(source),
                BackMedia: extraMedia))
        ];
    }

    private static Dictionary<string, string> FieldIdsByName(FlashcardCardType type)
    {
        // Assignment not Add because two fields may share a name while the type is edited.
        var byName = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var field in type.Fields)
            byName[field.Name.Trim()] = field.Id;
        return byName;
    }

    private static IReadOnlyList<FlashcardAttachment> MediaFor(
        string? template, FlashcardCardType type, FlashcardFact fact)
    {
        if (fact.Media.Count == 0)
            return [];

        var byName = FieldIdsByName(type);
        return
        [
            .. FieldsUsed(template)
                .Where(name => byName.ContainsKey(name))
                .SelectMany(name => fact.MediaOn(byName[name]))
        ];
    }

    private static bool Filled(FlashcardFact fact, string? fieldId) =>
        string.IsNullOrEmpty(fieldId) || fact.Value(fieldId).Trim().Length > 0;

    private static string JoinParagraphs(IEnumerable<string> parts) =>
        string.Join("\n\n", parts.Where(p => !string.IsNullOrEmpty(p)));
}
