using System;
using System.Collections.Generic;
using System.Text;

namespace Mnemo.Core.Models.Proofing;

/// <summary>Words compare in composed form. A dictionary and an editor can encode the same accented letter two ways.</summary>
public sealed class PersonalWordLookup
{
    public static readonly PersonalWordLookup Empty = new([]);

    private readonly HashSet<string> _everywhere = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, HashSet<string>> _byLanguage = new(StringComparer.OrdinalIgnoreCase);

    public PersonalWordLookup(IEnumerable<PersonalWord> words)
    {
        foreach (var entry in words ?? [])
        {
            var word = Normalize(entry?.Word ?? string.Empty);
            if (word.Length == 0)
                continue;

            if (string.IsNullOrWhiteSpace(entry!.Language))
            {
                _everywhere.Add(word);
                continue;
            }

            var primary = PrimarySubtag(entry.Language);
            if (!_byLanguage.TryGetValue(primary, out var bucket))
            {
                bucket = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                _byLanguage[primary] = bucket;
            }

            bucket.Add(word);
        }
    }

    /// <summary>Invalid Unicode is returned trimmed only. A lone surrogate has no composed form.</summary>
    public static string Normalize(string? word)
    {
        var trimmed = (word ?? string.Empty).Trim();
        if (trimmed.Length == 0)
            return string.Empty;

        try
        {
            return trimmed.Normalize(NormalizationForm.FormC);
        }
        catch (ArgumentException)
        {
            return trimmed;
        }
    }

    /// <summary>A word added with no scope counts everywhere. A scoped word counts for every language sharing its primary subtag.</summary>
    public bool Accepts(string word, IReadOnlyList<string> languages)
    {
        var probe = Normalize(word);
        if (probe.Length == 0)
            return false;

        if (_everywhere.Contains(probe))
            return true;

        if (_byLanguage.Count == 0 || languages is null)
            return false;

        foreach (var language in languages)
        {
            if (_byLanguage.TryGetValue(PrimarySubtag(language), out var bucket) && bucket.Contains(probe))
                return true;
        }

        return false;
    }

    public static string PrimarySubtag(string? tag)
    {
        var value = tag ?? string.Empty;
        var cut = value.IndexOfAny(['-', '_']);
        return cut < 0 ? value : value[..cut];
    }
}
