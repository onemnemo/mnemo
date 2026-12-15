using Mnemo.Core.Models.Notes;
using System.Collections.Generic;

namespace Mnemo.Core.Services;

public enum NotePdfPaperKind
{
    A4,
    Letter,
    Legal,
    A5
}

public enum NotePdfMarginPreset
{
    Normal,
    Narrow,
    Wide
}

public enum NotePdfPageNumberAlignment
{
    None,
    Left,
    Center,
    Right
}

public enum NotePdfEquationAlignment
{
    Center,
    Left
}

public enum NotePdfPageNumberFormat
{
    CurrentPage,

    CurrentAndTotalPages,

    PageOfTotal
}

public sealed class NotePdfExportOptions
{
    public NotePdfPaperKind Paper { get; init; } = NotePdfPaperKind.A4;

    public bool Landscape { get; init; }

    public NotePdfMarginPreset Margin { get; init; } = NotePdfMarginPreset.Normal;

    public bool IncludeNoteTitle { get; init; } = true;

    public bool IncludeTags { get; init; } = true;

    public float BaseFontSizePt { get; init; } = 11f;

    public NotePdfPageNumberAlignment PageNumberAlignment { get; init; } = NotePdfPageNumberAlignment.Center;

    public NotePdfPageNumberFormat PageNumberFormat { get; init; } = NotePdfPageNumberFormat.CurrentAndTotalPages;

    public string PageNumberWordedFormat { get; init; } = "Page {0} of {1}";

    public NotePdfHeader Header { get; init; } = NotePdfHeader.Empty;

    public bool RenderColors { get; init; } = true;

    public bool RenderImages { get; init; } = true;

    public bool RenderSubpageLinks { get; init; } = true;

    /// <summary>The block stores only the id. The caller resolves titles up front.</summary>
    public IReadOnlyDictionary<string, string>? SubpageTitlesById { get; init; }

    public string MissingSubpageTitle { get; init; } = "Untitled";

    /// <summary>
    /// The table of each database a Database block of the note names, keyed by database id. The composer runs on
    /// one note at a time, so the caller reads the databases first. A block with no entry prints nothing.
    /// </summary>
    public IReadOnlyDictionary<string, Mnemo.Core.Models.DatabaseTable>? DatabaseTables { get; init; }

    /// <summary>A callout prints its icon only when a colour emoji font is staged.</summary>
    public bool EmojiFontAvailable { get; init; }

    public NotePdfEquationAlignment EquationAlignment { get; init; } = NotePdfEquationAlignment.Center;

    public int PreviewRasterDpi { get; init; } = 120;

    /// <summary>Use the light theme palette. Its swatch7 also fills a plain highlight.</summary>
    public IReadOnlyDictionary<string, string>? BackgroundSwatchHexByName { get; init; }

    /// <summary>Use the light theme palette. Its swatch3 also inks links.</summary>
    public IReadOnlyDictionary<string, string>? ForegroundSwatchHexByName { get; init; }
}
