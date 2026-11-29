using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards.Generation;

public static class FlashcardCardTypeEdit
{
    private static readonly Regex FieldPattern = new(@"\{\{([^{}]+)\}\}", RegexOptions.Compiled);

    /// <summary>Renaming a field without this would silently blank what it filled in.</summary>
    public static FlashcardCardType CarryRenames(FlashcardCardType? previous, FlashcardCardType next)
    {
        ArgumentNullException.ThrowIfNull(next);
        if (previous is null)
            return next;

        var renamed = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var before in previous.Fields)
        {
            var after = next.Fields.FirstOrDefault(f => string.Equals(f.Id, before.Id, StringComparison.Ordinal));
            if (after is null || string.Equals(after.Name.Trim(), before.Name.Trim(), StringComparison.Ordinal))
                continue;
            renamed[before.Name.Trim()] = after.Name.Trim();
        }

        if (renamed.Count == 0)
            return next;

        return next with
        {
            Layouts =
            [
                .. next.Layouts.Select(layout => layout with
                {
                    Front = Rewrite(layout.Front, renamed),
                    Back = Rewrite(layout.Back, renamed),
                })
            ],
        };
    }

    private static readonly string[] OcclusionFieldIds =
    [
        FlashcardCardType.OcclusionImageFieldId,
        FlashcardCardType.OcclusionFrontFieldId,
        FlashcardCardType.OcclusionBackFieldId,
        FlashcardCardType.OcclusionMasksFieldId,
    ];

    /// <summary>The editor checks these first so this is only the store's last check.</summary>
    public static void Validate(FlashcardCardType type)
    {
        ArgumentNullException.ThrowIfNull(type);

        if (string.IsNullOrWhiteSpace(type.Id))
            throw new ArgumentException("A card type needs an id.", nameof(type));
        if (string.IsNullOrWhiteSpace(type.Name))
            throw new ArgumentException("A card type needs a name.", nameof(type));
        if (type.Fields.Count == 0)
            throw new ArgumentException("A card type needs at least one field.", nameof(type));

        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var field in type.Fields)
        {
            if (string.IsNullOrWhiteSpace(field.Id))
                throw new ArgumentException("Every field needs an id.", nameof(type));
            if (string.IsNullOrWhiteSpace(field.Name))
                throw new ArgumentException("Every field needs a name.", nameof(type));
            if (!ids.Add(field.Id))
                throw new ArgumentException($"Two fields share the id '{field.Id}'.", nameof(type));
        }

        if (!ids.Contains(type.SortFieldId))
            throw new ArgumentException("The sort field is not one of the fields.", nameof(type));

        if (!string.IsNullOrEmpty(type.Generator))
        {
            if (!ids.Contains(type.EffectiveGenerateFrom))
                throw new ArgumentException("The field cards are generated from is not one of the fields.", nameof(type));
            // The occlusion generator reads these by id so a missing one would make no cards.
            if (string.Equals(type.Generator, FlashcardGenerators.Occlusion, StringComparison.Ordinal)
                && OcclusionFieldIds.FirstOrDefault(id => !ids.Contains(id)) is { } missing)
                throw new ArgumentException($"Image occlusion needs its '{missing}' field.", nameof(type));
            return;
        }

        if (type.Layouts.Count == 0)
            throw new ArgumentException("A card type needs at least one card, or a generator.", nameof(type));

        var keys = new HashSet<string>(StringComparer.Ordinal);
        foreach (var layout in type.Layouts)
        {
            if (string.IsNullOrWhiteSpace(layout.Id))
                throw new ArgumentException("Every card needs an id.", nameof(type));
            if (!keys.Add(layout.Id))
                throw new ArgumentException($"Two cards share the id '{layout.Id}'.", nameof(type));
            if (!string.IsNullOrEmpty(layout.Requires) && !ids.Contains(layout.Requires))
                throw new ArgumentException($"Card '{layout.Id}' waits on a field that does not exist.", nameof(type));
        }
    }

    private static string Rewrite(string? template, Dictionary<string, string> renamed)
    {
        if (string.IsNullOrEmpty(template))
            return string.Empty;

        // One pass so two fields that swap names come out swapped.
        return FieldPattern.Replace(template, match =>
            renamed.TryGetValue(match.Groups[1].Value.Trim(), out var name)
                ? $"{{{{{name}}}}}"
                : match.Value);
    }
}
