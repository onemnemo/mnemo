using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models;

public class Note
{
    public string NoteId { get; set; } = Guid.NewGuid().ToString();

    /// <summary>NoteId stays internal as the durable storage key. Empty until the sid migration has run over this note.</summary>
    public string Sid { get; set; } = string.Empty;

    /// <summary>It must never decrease even on restore. Zero means the note predates the migration.</summary>
    public long Ver { get; set; }

    public string Title { get; set; } = string.Empty;

    public string? FolderId { get; set; }

    /// <summary>Does not replace the folder hierarchy.</summary>
    public string? ParentNoteId { get; set; }

    public int Order { get; set; }

    public string FolderPath { get; set; } = string.Empty;

    /// <summary>Legacy markdown. Blocks are used for editing when present.</summary>
    public string Content { get; set; } = string.Empty;

    /// <summary>When null or empty the editor uses a single text block from Content.</summary>
    public List<Block>? Blocks { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public DateTime ModifiedAt { get; set; } = DateTime.UtcNow;

    public bool IsFavorite { get; set; }

    /// <summary>Null when the note has the neutral file mark instead.</summary>
    public string? Emoji { get; set; }

    /// <summary>A reader that does not recognize a token draws no cover. A token's file must also be collected by NoteAssetReferenceSource in Mnemo.Host. Otherwise the asset sweep deletes it.</summary>
    public string? Cover { get; set; }

    /// <summary>Fractions of the natural size. Kept apart from Cover because the asset sweep parses that token.</summary>
    public string? CoverCrop { get; set; }

    /// <summary>Plain labels. No colour is stored because the chip colour derives from the label.</summary>
    public List<string> Tags { get; set; } = new();
}
