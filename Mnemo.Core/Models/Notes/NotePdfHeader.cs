using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models.Notes;

public enum NotePdfHeaderPosition
{
    Left,
    Center,
    Right
}

public sealed record NotePdfHeaderField(NotePdfHeaderPosition Position, string Text);

public sealed record NotePdfHeader(IReadOnlyList<NotePdfHeaderField> Fields, bool SkipFirstPage)
{
    public const int MaxTextLength = 120;

    public static NotePdfHeader Empty { get; } = new([], false);

    /// <summary>Keeps only the first field for each position. Fields come out in the order left then center then right.</summary>
    public static NotePdfHeader Clean(IEnumerable<NotePdfHeaderField>? fields, bool skipFirstPage)
    {
        var byPosition = new Dictionary<NotePdfHeaderPosition, string>();
        foreach (var field in fields ?? [])
        {
            if (!Enum.IsDefined(field.Position) || byPosition.ContainsKey(field.Position))
                continue;

            var text = FlattenControls(field.Text ?? string.Empty).Trim();
            if (text.Length > MaxTextLength)
                text = text[..MaxTextLength].TrimEnd();
            if (text.Length > 0)
                byPosition[field.Position] = text;
        }

        var clean = new List<NotePdfHeaderField>(3);
        foreach (var position in new[] { NotePdfHeaderPosition.Left, NotePdfHeaderPosition.Center, NotePdfHeaderPosition.Right })
        {
            if (byPosition.TryGetValue(position, out var text))
                clean.Add(new NotePdfHeaderField(position, text));
        }
        return new NotePdfHeader(clean, skipFirstPage);
    }

    /// <summary>Headers are one line. Control characters become spaces.</summary>
    private static string FlattenControls(string text)
    {
        var chars = text.ToCharArray();
        for (var i = 0; i < chars.Length; i++)
        {
            if (char.IsControl(chars[i]))
                chars[i] = ' ';
        }
        return new string(chars);
    }
}
