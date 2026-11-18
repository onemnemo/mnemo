using System;
using System.Collections.Generic;

namespace Mnemo.Core.Services;

public enum NotePdfHeaderPosition
{
    Left,
    Center,
    Right
}

/// <summary>One piece of free text printed at the top of every page, at one of the three positions.</summary>
public sealed record NotePdfHeaderField(NotePdfHeaderPosition Position, string Text);

/// <summary>The header of an exported note: up to three fields, one per position.</summary>
public sealed record NotePdfHeader(IReadOnlyList<NotePdfHeaderField> Fields, bool SkipFirstPage)
{
    /// <summary>The longest text one field keeps.</summary>
    public const int MaxTextLength = 120;

    public static NotePdfHeader Empty { get; } = new([], false);

    /// <summary>
    /// Trims each text, drops empty ones, cuts long ones to <see cref="MaxTextLength"/> and keeps only
    /// the first field for each position, in left, centre, right order.
    /// </summary>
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

    /// <summary>A header is one line, so a newline, a tab or any other control character becomes a space.</summary>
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

/// <summary>
/// Remembers the header last used when exporting each note, in the profile and never in the note,
/// so the note's content, sync and backup shape stay as they are.
/// </summary>
public interface INotePdfHeaderStore
{
    /// <summary>The header last used for this note, or <see cref="NotePdfHeader.Empty"/> when it was never exported.</summary>
    Task<NotePdfHeader> GetAsync(string noteId, CancellationToken ct = default);

    /// <summary>Remembers the cleaned header. An empty header removes the entry.</summary>
    Task<NotePdfHeader> SetAsync(string noteId, NotePdfHeader header, CancellationToken ct = default);

    /// <summary>Drops the entries of notes that no longer exist, as told by <paramref name="exists"/>.</summary>
    Task PruneAsync(Func<string, Task<bool>> exists, CancellationToken ct = default);
}
