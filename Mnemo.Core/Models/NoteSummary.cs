using System;
using System.Collections.Generic;
using System.Linq;

namespace Mnemo.Core.Models;

/// <summary>Timestamps keep their stored kind. Relabelling is left to the presenter.</summary>
public sealed record NoteSummary(
    string NoteId,
    string Sid,
    long Ver,
    string Title,
    string? FolderId,
    string? ParentNoteId,
    int Order,
    bool IsFavorite,
    DateTime CreatedAt,
    DateTime ModifiedAt,
    string? Emoji,
    string? Cover,
    string? CoverCrop,
    IReadOnlyList<string> Tags)
{
    /// <summary>Any other way of producing a summary must agree with it field for field.</summary>
    public static NoteSummary FromNote(Note note)
    {
        ArgumentNullException.ThrowIfNull(note);
        return new NoteSummary(
            note.NoteId,
            note.Sid,
            note.Ver,
            note.Title,
            note.FolderId,
            note.ParentNoteId,
            note.Order,
            note.IsFavorite,
            note.CreatedAt,
            note.ModifiedAt,
            note.Emoji,
            note.Cover,
            note.CoverCrop,
            note.Tags is null ? [] : [.. note.Tags]);
    }
}
