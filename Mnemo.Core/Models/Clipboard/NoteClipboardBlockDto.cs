using System.Collections.Generic;
using Mnemo.Core.Models;

namespace Mnemo.Core.Models.Clipboard;

public sealed class NoteClipboardBlockDto
{
    public BlockType Type { get; set; }
    /// <summary>Used only when Runs is null or empty.</summary>
    public string? Content { get; set; }
    public List<NoteClipboardRunDto>? Runs { get; set; }
    public bool? IsChecked { get; set; }
    public int? ListNumberIndex { get; set; }
    public string? CodeLanguage { get; set; }

    public string? ImagePath { get; set; }

    public string? ImageAlt { get; set; }

    /// <summary>Display width in layout units. 0 means natural size.</summary>
    public double? ImageWidth { get; set; }

    public string? ImageAlign { get; set; }

    public List<NoteClipboardBlockDto>? Children { get; set; }

    /// <summary>The left block holds ColumnSplitRatio.</summary>
    public string? ColumnPairId { get; set; }

    public string? ColumnSide { get; set; }

    /// <summary>Left column width as a fraction.</summary>
    public double? ColumnSplitRatio { get; set; }

    public string? EquationLatex { get; set; }

    public string? ReferenceNoteId { get; set; }
}
