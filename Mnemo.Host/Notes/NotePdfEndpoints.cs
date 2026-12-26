using System.Globalization;
using Mnemo.Core.Models.Notes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Lifecycle;
using Mnemo.Infrastructure.Services.Databases.Export;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Pdf;

namespace Mnemo.Host.Notes;

// A cancelled request kills its Typst process so a superseded preview stops.
public static class NotePdfEndpoints
{
    private const string LogCategory = "Notes.Pdf";
    private const string PdfContentType = "application/pdf";

    public static void MapNotePdf(this IEndpointRouteBuilder endpoints)
    {
        // Kept in the profile so the note itself is untouched.
        endpoints.MapGet("/api/notes/{id}/pdf/header", async (
            string id,
            INoteService notes,
            INotePdfHeaderStore headers,
            CancellationToken cancellationToken) =>
        {
            if (await notes.GetNoteAsync(id).ConfigureAwait(false) is null)
                return Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."));

            return Results.Ok(ToDto(await headers.GetAsync(id, cancellationToken).ConfigureAwait(false)));
        }).RequireNotesMigrated();

        endpoints.MapPut("/api/notes/{id}/pdf/header", async (
            string id,
            NotePdfHeaderDto? body,
            INoteService notes,
            INotePdfHeaderStore headers,
            CancellationToken cancellationToken) =>
        {
            if (await notes.GetNoteAsync(id).ConfigureAwait(false) is null)
                return Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."));

            var header = ParseHeader(body?.HeaderFields, body?.SkipFirstPage);
            var saved = await headers.SetAsync(id, header, cancellationToken).ConfigureAwait(false);
            // Stale entries are pruned here since a write is already happening.
            await headers.PruneAsync(async noteId => await notes.GetNoteAsync(noteId).ConfigureAwait(false) is not null, cancellationToken)
                .ConfigureAwait(false);
            return Results.Ok(ToDto(saved));
        }).RequireNotesMigrated();

        endpoints.MapPost("/api/notes/{id}/pdf/preview", async (
            string id,
            NotePdfExportOptionsDto? body,
            INoteService notes,
            IDatabaseStore databases,
            ILocalizationService localization,
            INotePdfExportService pdf,
            ILoggerService logger,
            CancellationToken cancellationToken) =>
        {
            var note = await notes.GetNoteAsync(id).ConfigureAwait(false);
            if (note is null)
                return Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."));

            var options = await BuildOptionsAsync(body, note, notes, databases, localization, cancellationToken, preview: true).ConfigureAwait(false);
            return await RenderAsync(note, options, pdf, logger, downloadName: null, cancellationToken)
                .ConfigureAwait(false);
        }).RequireNotesMigrated();

        endpoints.MapPost("/api/notes/{id}/pdf/export", async (
            string id,
            NotePdfExportOptionsDto? body,
            INoteService notes,
            IDatabaseStore databases,
            ILocalizationService localization,
            INotePdfExportService pdf,
            ILoggerService logger,
            CancellationToken cancellationToken) =>
        {
            var note = await notes.GetNoteAsync(id).ConfigureAwait(false);
            if (note is null)
                return Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."));

            var options = await BuildOptionsAsync(body, note, notes, databases, localization, cancellationToken).ConfigureAwait(false);
            return await RenderAsync(note, options, pdf, logger, DownloadName(note.Title), cancellationToken)
                .ConfigureAwait(false);
        }).RequireNotesMigrated();

        // The export route returns bytes for the browser to save. This route writes to the chosen destination instead.
        endpoints.MapPost("/api/notes/{id}/pdf/save", async (
            string id,
            NotePdfSaveRequestDto body,
            INoteService notes,
            IDatabaseStore databases,
            ILocalizationService localization,
            INotePdfExportService pdf,
            ExportGrants grants,
            ISettingsService settings,
            ILoggerService logger,
            CancellationToken cancellationToken) =>
        {
            var note = await notes.GetNoteAsync(id).ConfigureAwait(false);
            if (note is null)
                return Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."));

            // Refused before the render so an unchosen destination costs nothing.
            if (!grants.TryConsume(body.Grant, out var target))
                return Results.BadRequest(new ErrorDto("unknown_grant", "That destination was not chosen, or the choice has lapsed."));

            var options = await BuildOptionsAsync(body.Options, note, notes, databases, localization, cancellationToken).ConfigureAwait(false);
            var pending = string.Empty;
            try
            {
                var bytes = await pdf.GeneratePdfAsync(note, options, cancellationToken).ConfigureAwait(false);
                pending = ExportDestination.PathFor(target);
                await File.WriteAllBytesAsync(pending, bytes, cancellationToken).ConfigureAwait(false);
                return await ExportDestination.CommitAsync(target!, pending, settings).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                ExportDestination.Discard(pending);
                throw;
            }
            catch (TypstToolchainUnavailableException ex)
            {
                logger.Error(LogCategory, "Typst toolchain unavailable for PDF export.", ex);
                return Results.Json(
                    new ErrorDto("pdf_unavailable", "PDF export is not available on this server."),
                    statusCode: StatusCodes.Status503ServiceUnavailable);
            }
            catch (TypstCompileException ex)
            {
                logger.Error(LogCategory, "Typst failed to render a note to PDF.", ex);
                return Results.Json(
                    new ErrorDto("pdf_failed", "The note could not be rendered to PDF."),
                    statusCode: StatusCodes.Status500InternalServerError);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                // The user picked the place so the error goes back to them rather than only the log.
                return ExportDestination.Failed(target!, pending, logger, LogCategory, ex);
            }
        }).RequireNotesMigrated();
    }

    private static async Task<IResult> RenderAsync(
        Note note,
        NotePdfExportOptions options,
        INotePdfExportService pdf,
        ILoggerService logger,
        string? downloadName,
        CancellationToken cancellationToken)
    {
        try
        {
            var bytes = await pdf.GeneratePdfAsync(note, options, cancellationToken).ConfigureAwait(false);
            return downloadName is null
                ? Results.File(bytes, PdfContentType)
                : Results.File(bytes, PdfContentType, downloadName);
        }
        catch (TypstToolchainUnavailableException ex)
        {
            // A deployment problem rather than a bad request.
            logger.Error(LogCategory, "Typst toolchain unavailable for PDF export.", ex);
            return Results.Json(
                new ErrorDto("pdf_unavailable", "PDF export is not available on this server."),
                statusCode: StatusCodes.Status503ServiceUnavailable);
        }
        catch (TypstCompileException ex)
        {
            // Stderr is a developer detail so only the log gets it.
            logger.Error(LogCategory, "Typst failed to render a note to PDF.", ex);
            return Results.Json(
                new ErrorDto("pdf_failed", "The note could not be rendered to PDF."),
                statusCode: StatusCodes.Status500InternalServerError);
        }
        // A superseded preview is a client abort not a server error so cancellation propagates.
    }

    private static string PreviewCutNote(ILocalizationService localization, int shown, int total)
    {
        var culture = CultureFor(localization.CurrentLanguage);
        return localization.T("DatabasePdfPreviewCut", "NotesEditor")
            .Replace("{shown}", shown.ToString("N0", culture), StringComparison.Ordinal)
            .Replace("{total}", total.ToString("N0", culture), StringComparison.Ordinal);
    }

    private static CultureInfo CultureFor(string language)
    {
        try
        {
            return CultureInfo.GetCultureInfo(language);
        }
        catch (CultureNotFoundException)
        {
            return CultureInfo.InvariantCulture;
        }
    }

    private static async Task<NotePdfExportOptions> BuildOptionsAsync(
        NotePdfExportOptionsDto? dto,
        Note note,
        INoteService notes,
        IDatabaseStore databases,
        ILocalizationService localization,
        CancellationToken cancellationToken,
        bool preview = false)
    {
        var defaults = new NotePdfExportOptions();
        var renderSubpages = dto?.RenderSubpageLinks ?? defaults.RenderSubpageLinks;
        return new NotePdfExportOptions
        {
            Paper = ParsePaper(dto?.Paper, defaults.Paper),
            Landscape = dto?.Landscape ?? defaults.Landscape,
            Margin = ParseMargin(dto?.Margin, defaults.Margin),
            IncludeNoteTitle = dto?.IncludeNoteTitle ?? defaults.IncludeNoteTitle,
            IncludeTags = dto?.IncludeTags ?? defaults.IncludeTags,
            BaseFontSizePt = dto?.BaseFontSizePt is { } pt && pt is >= 6f and <= 32f ? pt : defaults.BaseFontSizePt,
            PageNumberAlignment = ParseAlignment(dto?.PageNumberAlignment, defaults.PageNumberAlignment),
            PageNumberFormat = ParseFormat(dto?.PageNumberFormat, defaults.PageNumberFormat),
            PageNumberWordedFormat = Text(dto?.PageNumberWordedFormat, defaults.PageNumberWordedFormat),
            RenderColors = dto?.RenderColors ?? defaults.RenderColors,
            RenderImages = dto?.RenderImages ?? defaults.RenderImages,
            RenderSubpageLinks = renderSubpages,
            SubpageTitlesById = renderSubpages
                ? await ResolveSubpageTitlesAsync(note, notes).ConfigureAwait(false)
                : null,
            MissingSubpageTitle = Text(dto?.MissingSubpageTitle, defaults.MissingSubpageTitle),
            DatabaseTables = note.Blocks is { Count: > 0 } blocks
                ? await DatabaseTables.ForBlocksAsync(
                    databases,
                    blocks,
                    DatabaseTables.DefaultNames(localization),
                    cancellationToken,
                    preview ? DatabaseTables.PreviewRows : null,
                    (shown, total) => PreviewCutNote(localization, shown, total),
                    ShownViews(dto?.Databases)).ConfigureAwait(false)
                : null,
            EmojiFontAvailable = NoteTypstEmojiFont.EnsureStaged() is not null,
            Header = ParseHeader(dto?.HeaderFields, dto?.SkipFirstPage),
            EquationAlignment = ParseEquationAlign(dto?.EquationAlign),
            // Inline color tokens resolve against the light palette because no theme applies.
            BackgroundSwatchHexByName = NotePdfSwatches.Background,
            ForegroundSwatchHexByName = NotePdfSwatches.Foreground,
        };
    }

    private static Dictionary<string, DatabaseShown>? ShownViews(IReadOnlyDictionary<string, NotePdfDatabaseViewDto>? views) =>
        views?.ToDictionary(
            pair => pair.Key,
            pair => new DatabaseShown(pair.Value?.RowIds ?? [], pair.Value?.PropertyIds ?? []),
            StringComparer.Ordinal);

    // A reference that no longer resolves is left out so the composer prints the stand-in.
    private static async Task<IReadOnlyDictionary<string, string>?> ResolveSubpageTitlesAsync(Note note, INoteService notes)
    {
        var ids = NotePdfSubpages.CollectReferencedNoteIds(note);
        if (ids.Count == 0)
            return null;

        var titles = new Dictionary<string, string>(ids.Count, StringComparer.Ordinal);
        foreach (var id in ids)
        {
            var referenced = await notes.GetNoteAsync(id).ConfigureAwait(false);
            if (!string.IsNullOrWhiteSpace(referenced?.Title))
                titles[id] = referenced!.Title.Trim();
        }
        return titles;
    }

    internal static NotePdfEquationAlignment ParseEquationAlign(string? value) =>
        string.Equals(value?.Trim(), "left", StringComparison.OrdinalIgnoreCase)
            ? NotePdfEquationAlignment.Left
            : NotePdfEquationAlignment.Center;

    internal static NotePdfHeader ParseHeader(IReadOnlyList<NotePdfHeaderFieldDto>? fields, bool? skipFirstPage)
    {
        var parsed = new List<NotePdfHeaderField>();
        foreach (var field in fields ?? [])
        {
            NotePdfHeaderPosition? position = field.Position?.Trim().ToLowerInvariant() switch
            {
                "left" => NotePdfHeaderPosition.Left,
                "center" or "centre" => NotePdfHeaderPosition.Center,
                "right" => NotePdfHeaderPosition.Right,
                _ => null,
            };
            if (position is { } at)
                parsed.Add(new NotePdfHeaderField(at, field.Text ?? string.Empty));
        }
        return NotePdfHeader.Clean(parsed, skipFirstPage ?? false);
    }

    internal static NotePdfHeaderDto ToDto(NotePdfHeader header) => new(
        [.. header.Fields.Select(f => new NotePdfHeaderFieldDto(
            f.Text,
            f.Position switch
            {
                NotePdfHeaderPosition.Left => "left",
                NotePdfHeaderPosition.Right => "right",
                _ => "center",
            }))],
        header.SkipFirstPage);

    private static string Text(string? value, string fallback) =>
        string.IsNullOrWhiteSpace(value) ? fallback : value!.Trim();

    private static NotePdfPaperKind ParsePaper(string? value, NotePdfPaperKind fallback) => value?.Trim().ToLowerInvariant() switch
    {
        "a4" => NotePdfPaperKind.A4,
        "letter" or "us-letter" or "usletter" => NotePdfPaperKind.Letter,
        "legal" or "us-legal" or "uslegal" => NotePdfPaperKind.Legal,
        "a5" => NotePdfPaperKind.A5,
        _ => fallback,
    };

    private static NotePdfMarginPreset ParseMargin(string? value, NotePdfMarginPreset fallback) => value?.Trim().ToLowerInvariant() switch
    {
        "normal" => NotePdfMarginPreset.Normal,
        "narrow" => NotePdfMarginPreset.Narrow,
        "wide" => NotePdfMarginPreset.Wide,
        _ => fallback,
    };

    private static NotePdfPageNumberAlignment ParseAlignment(string? value, NotePdfPageNumberAlignment fallback) => value?.Trim().ToLowerInvariant() switch
    {
        "none" => NotePdfPageNumberAlignment.None,
        "left" => NotePdfPageNumberAlignment.Left,
        "center" or "centre" => NotePdfPageNumberAlignment.Center,
        "right" => NotePdfPageNumberAlignment.Right,
        _ => fallback,
    };

    private static NotePdfPageNumberFormat ParseFormat(string? value, NotePdfPageNumberFormat fallback) => value?.Trim().ToLowerInvariant() switch
    {
        "current" => NotePdfPageNumberFormat.CurrentPage,
        "currentandtotal" or "current-and-total" or "currenttotal" => NotePdfPageNumberFormat.CurrentAndTotalPages,
        "worded" or "pageoftotal" or "page-of-total" => NotePdfPageNumberFormat.PageOfTotal,
        _ => fallback,
    };

    internal static string DownloadName(string? title)
    {
        var name = string.IsNullOrWhiteSpace(title) ? "note" : title!;
        name = PortableFileName.ReplaceInvalidCharacters(name);
        // A space that a trailing dot hid is removed by the second trim.
        name = name.Trim().Trim('.').Trim();
        return (string.IsNullOrWhiteSpace(name) || ReservedFileNames.IsReserved(name) ? "note" : name) + ".pdf";
    }
}
