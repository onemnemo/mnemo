using Mnemo.Core.Models.Notes;

namespace Mnemo.Host.Contracts;

/// <summary>
/// An omitted field takes the default and an unrecognized string falls back to it.
/// The text fields hold the client's own translations.
/// </summary>
public sealed record NotePdfExportOptionsDto(
    string? Paper = null,
    bool? Landscape = null,
    string? Margin = null,
    bool? IncludeNoteTitle = null,
    bool? IncludeTags = null,
    float? BaseFontSizePt = null,
    string? PageNumberAlignment = null,
    string? PageNumberFormat = null,
    string? PageNumberWordedFormat = null, // "{0}" is the page, "{1}" the total
    bool? RenderColors = null,
    bool? RenderImages = null,
    bool? RenderSubpageLinks = null,
    string? MissingSubpageTitle = null,
    IReadOnlyList<NotePdfHeaderFieldDto>? HeaderFields = null,
    bool? SkipFirstPage = null,
    string? EquationAlign = null,      // "left", anything else centres
    IReadOnlyDictionary<string, NotePdfDatabaseViewDto>? Databases = null);

/// <summary>The rows and columns a database shows in the app, in order, so the PDF prints what the page shows.</summary>
public sealed record NotePdfDatabaseViewDto(IReadOnlyList<string>? RowIds = null, IReadOnlyList<string>? PropertyIds = null);

public sealed record NotePdfHeaderFieldDto(string? Text = null, string? Position = null);

public sealed record NotePdfHeaderDto(IReadOnlyList<NotePdfHeaderFieldDto>? HeaderFields = null, bool? SkipFirstPage = null);

/// <param name="Grant">The path never travels in the body.</param>
public sealed record NotePdfSaveRequestDto(
    NotePdfExportOptionsDto? Options,
    string? Grant);
