using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Enums;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Library;
using Mnemo.Host.Contracts;
using Mnemo.Host.Inbox;
using Mnemo.Host.Lifecycle;
using Mnemo.Host.Transfer;

namespace Mnemo.Host.Flashcards;

/// <summary>The desktop passes a picked path. A browser uploads first and the import commits the staged files.</summary>
public static class TransferEndpoints
{
    private const string FlashcardsContentType = "flashcards";
    private const string LogCategory = "Flashcards.Transfer";

    private const int MaxBatchFiles = 50;

    /// <summary>Its item count is decks. Other formats count cards.</summary>
    private const string PackageFormatId = "flashcards.mnemo";

    /// <summary>Other formats report no count before import.</summary>
    private static readonly HashSet<string> FormatsWithTrustedPreview = new(StringComparer.OrdinalIgnoreCase)
    {
        "flashcards.anki",
        "flashcards.csv",
    };

    public static void MapFlashcardTransfer(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/flashcards/transfer/formats", (IImportExportCoordinator transfer) =>
            transfer.GetCapabilities(FlashcardsContentType).Select(TransferFormatDto.FromModel).ToList());

        MapUploads(endpoints);
        MapImport(endpoints);
        MapExport(endpoints);
    }

    private static void MapUploads(IEndpointRouteBuilder endpoints)
    {
        // The multipart body is read directly so no antiforgery filter is attached.
        endpoints.MapPost("/api/flashcards/transfer/uploads", async (
            HttpRequest request,
            IImportExportCoordinator transfer,
            CancellationToken cancellationToken) =>
        {
            if (!request.HasFormContentType)
                return Results.BadRequest(new ErrorDto("invalid_upload", "Expected a multipart form upload."));

            // Raised so an oversized upload reaches the size check instead of failing as a 500.
            var sizeLimit = request.HttpContext.Features.Get<IHttpMaxRequestBodySizeFeature>();
            if (sizeLimit is { IsReadOnly: false })
                sizeLimit.MaxRequestBodySize = TransferLimits.MaxRequestBytes;

            IFormCollection form;
            try
            {
                form = await request
                    .ReadFormAsync(new FormOptions { MultipartBodyLengthLimit = TransferLimits.MaxRequestBytes }, cancellationToken)
                    .ConfigureAwait(false);
            }
            catch (BadHttpRequestException)
            {
                return Results.Json(
                    new ErrorDto("file_too_large", $"The file exceeds the {TransferLimits.MaxFileMegabytes} MB limit."),
                    statusCode: StatusCodes.Status413PayloadTooLarge);
            }

            var file = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
            if (file is null || file.Length == 0)
                return Results.BadRequest(new ErrorDto("empty_upload", "No file was uploaded."));
            if (TransferStagingStore.IsProfileBackup(file.FileName))
                return Results.BadRequest(new ErrorDto(
                    TransferStagingStore.ProfileBackupImportCode,
                    TransferStagingStore.ProfileBackupImportMessage));
            if (file.Length > TransferLimits.MaxFileBytes)
                return Results.BadRequest(new ErrorDto("file_too_large", $"The file exceeds the {TransferLimits.MaxFileMegabytes} MB limit."));

            var extension = Path.GetExtension(file.FileName);
            var format = ResolveImportFormat(transfer, extension);
            if (format is null)
                return Results.BadRequest(new ErrorDto("unsupported_format", $"'{extension}' files cannot be imported."));

            TransferStagingStore.SweepStale();
            var (uploadId, path) = TransferStagingStore.CreateUpload(file.FileName);
            try
            {
                await using (var stream = File.Create(path))
                    await file.CopyToAsync(stream, cancellationToken).ConfigureAwait(false);

                return await DescribeStagedAsync(transfer, uploadId, path, file.Length, format, cancellationToken).ConfigureAwait(false);
            }
            catch (Exception)
            {
                TransferStagingStore.DeleteUpload(uploadId);
                throw;
            }
        });

        endpoints.MapDescribeStaged("/api/flashcards/transfer/uploads/{uploadId}/describe", FlashcardsContentType, ResolveImportFormat, DescribeStagedAsync);

        endpoints.MapDelete("/api/flashcards/transfer/uploads/{uploadId}", (string uploadId) =>
        {
            TransferStagingStore.Consume(uploadId, FlashcardsContentType);
            return Results.NoContent();
        });
    }

    private static void MapImport(IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/flashcards/transfer/import", async (
            TransferImportDto body,
            IImportExportCoordinator transfer,
            IFlashcardLibraryService library,
            [FromServices] IInboxService? inbox,
            ILoggerService logger,
            CancellationToken cancellationToken) =>
        {
            // Deduplicated first because importing consumes the staged bytes.
            var uploadIds = (body.UploadIds ?? []).Distinct(StringComparer.Ordinal).ToList();
            if (uploadIds.Count == 0)
                return Results.BadRequest(new ErrorDto("no_uploads", "No files were selected to import."));
            if (uploadIds.Count > MaxBatchFiles)
                return Results.BadRequest(new ErrorDto("too_many_files", $"At most {MaxBatchFiles} files can be imported at once."));

            // Reject an unknown policy here since it would otherwise silently become KeepBoth.
            var policy = ImportConflictPolicy.KeepBoth;
            if (!string.IsNullOrWhiteSpace(body.ConflictPolicy) &&
                !Enum.TryParse(body.ConflictPolicy, ignoreCase: true, out policy))
            {
                return Results.BadRequest(new ErrorDto("invalid_conflict_policy",
                    $"'{body.ConflictPolicy}' is not a conflict policy."));
            }

            // Checked before any staged file is consumed so a missing folder never shows.
            var targetFolderId = string.IsNullOrWhiteSpace(body.TargetFolderId) ? null : body.TargetFolderId.Trim();
            if (targetFolderId is not null)
            {
                var known = await library.ListFoldersAsync(cancellationToken).ConfigureAwait(false);
                if (!known.Any(f => f.Id == targetFolderId))
                    return Results.BadRequest(new ErrorDto("unknown_folder", $"No deck folder '{targetFolderId}'."));
            }

            var succeeded = 0;
            var importedCards = 0;
            var measure = false;
            var warnings = new List<TransferWarningDto>();
            var errors = new ImportErrors();

            var pending = new HashSet<string>(uploadIds, StringComparer.Ordinal);
            var cardsBefore = 0;
            var measured = false;

            try
            {
                foreach (var uploadId in uploadIds)
                {
                    var path = TransferStagingStore.ResolveUpload(uploadId);
                    if (path is null)
                    {
                        pending.Remove(uploadId);
                        errors.Add("ImportFileUnavailable", null, "A selected file is no longer available.");
                        continue;
                    }

                    var name = Path.GetFileName(path);
                    var format = ResolveImportFormat(transfer, Path.GetExtension(path));
                    if (format is null)
                    {
                        pending.Remove(uploadId);
                        TransferStagingStore.Consume(uploadId, FlashcardsContentType);
                        errors.Add("ImportFileTypeUnsupported", name, "Not a supported file type.");
                        continue;
                    }

                    // Only a package needs the expensive measure because other formats report a card count.
                    if (!measured && string.Equals(format.FormatId, PackageFormatId, StringComparison.OrdinalIgnoreCase))
                    {
                        cardsBefore = await CountCardsAsync(library, cancellationToken).ConfigureAwait(false);
                        measure = true;
                        measured = true;
                    }

                    try
                    {
                        var request = new ImportExportRequest
                        {
                            ContentType = FlashcardsContentType,
                            FormatId = format.FormatId,
                            FilePath = path,
                        };
                        request.Options[ImportExportOptionKeys.ConflictPolicy] = policy;
                        if (targetFolderId is not null)
                            request.Options[ImportExportOptionKeys.TargetFolderId] = targetFolderId;

                        // Uses no request token because a cancelled import would leave a half-imported file.
                        var result = await transfer.ImportAsync(request, CancellationToken.None).ConfigureAwait(false);
                        var value = result.Value;
                        if (!result.IsSuccess || value is null || !value.Success)
                        {
                            errors.Add(value?.ErrorKey ?? "ImportFileFailed", name, result.ErrorMessage ?? value?.ErrorMessage ?? "Import failed.");
                            continue;
                        }

                        succeeded++;
                        if (!string.Equals(format.FormatId, PackageFormatId, StringComparison.OrdinalIgnoreCase) &&
                            value.ProcessedCounts.TryGetValue(FlashcardsContentType, out var cards))
                        {
                            importedCards += cards;
                        }

                        warnings.AddRange(value.Warnings.Select(warning => TransferWarningDto.FromModel(warning).WithFileName(name)));
                    }
                    catch (Exception ex)
                    {
                        // One bad file must not discard the results of the others.
                        errors.Add("ImportFileFailed", name, $"{ex.GetType().Name}: {ex.Message}");
                    }
                    finally
                    {
                        // Consumed either way since a retry of the same bytes would fail again.
                        pending.Remove(uploadId);
                        TransferStagingStore.Consume(uploadId, FlashcardsContentType);
                    }
                }
            }
            finally
            {
                foreach (var leftover in pending)
                    TransferStagingStore.Consume(leftover, FlashcardsContentType);
            }

            if (measure)
            {
                // A package reports decks so the cards it added are measured instead.
                var cardsAfter = await CountCardsAsync(library, cancellationToken).ConfigureAwait(false);
                importedCards = Math.Max(importedCards, cardsAfter - cardsBefore);
            }

            await InboxSources.ImportFailedAsync(inbox, logger, errors.Log).ConfigureAwait(false);
            TransferWarningLog.Log(logger, LogCategory, warnings);

            return Results.Ok(new TransferImportResultDto(
                succeeded,
                uploadIds.Count - succeeded,
                Math.Max(0, importedCards),
                warnings,
                errors.Wire));
        }).RequireLibraryReady();
    }

    private static void MapExport(IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/flashcards/transfer/export", async (
            TransferExportDto body,
            IImportExportCoordinator transfer,
            IFlashcardLibraryService library,
            ExportGrants grants,
            ISettingsService settings,
            ILoggerService logger,
            CancellationToken cancellationToken) =>
        {
            var deckIds = (body.DeckIds ?? []).Where(id => !string.IsNullOrWhiteSpace(id)).Distinct(StringComparer.Ordinal).ToArray();
            var folderIds = (body.FolderIds ?? []).Where(id => !string.IsNullOrWhiteSpace(id)).Distinct(StringComparer.Ordinal).ToArray();
            if (deckIds.Length == 0 && folderIds.Length == 0)
                return Results.BadRequest(new ErrorDto("no_decks", "No decks were selected to export."));

            var format = transfer.GetCapabilities(FlashcardsContentType)
                .FirstOrDefault(c => c.SupportsExport && string.Equals(c.FormatId, body.FormatId, StringComparison.OrdinalIgnoreCase));
            if (format is null)
                return Results.BadRequest(new ErrorDto("unsupported_format", $"'{body.FormatId}' is not an export format."));

            string? folderName = null;
            if (folderIds.Length > 0)
            {
                var folders = await library.ListFoldersAsync(cancellationToken).ConfigureAwait(false);
                if (folderIds.FirstOrDefault(id => folders.All(f => f.Id != id)) is { } unknown)
                    return Results.BadRequest(new ErrorDto("unknown_folder", $"No deck folder '{unknown}'."));

                var subtree = FolderSubtree.Of(folders, f => f.Id, f => f.ParentId, folderIds);
                var decks = await library.ListDecksAsync(cancellationToken).ConfigureAwait(false);
                deckIds = deckIds
                    .Concat(decks.Where(d => d.Header.FolderId is { } folder && subtree.Contains(folder)).Select(d => d.Id))
                    .Distinct(StringComparer.Ordinal)
                    .ToArray();
                if (deckIds.Length == 0)
                    return Results.BadRequest(new ErrorDto("no_decks", "No decks were selected to export."));
                if (folderIds.Length == 1)
                    folderName = folders.First(f => f.Id == folderIds[0]).Name;
            }

            // Only the package keeps folders because CSV and Anki would read anything else as every deck.
            object payload = folderIds.Length > 0 && string.Equals(format.FormatId, PackageFormatId, StringComparison.OrdinalIgnoreCase)
                ? new PackageSelection(deckIds, folderIds)
                : deckIds;

            if (ExportDestination.Claim(body.Grant, grants, out var target) is { } refusal)
                return refusal;

            var extension = format.Extensions.FirstOrDefault() ?? ".mnemo";
            var path = string.Empty;
            try
            {
                path = ExportDestination.PathFor(target, extension);
                var request = new ImportExportRequest
                {
                    ContentType = FlashcardsContentType,
                    FormatId = format.FormatId,
                    FilePath = path,
                    Payload = payload,
                };
                if (!string.IsNullOrWhiteSpace(body.Kind))
                    request.Options[ImportExportOptionKeys.PackageKind] = body.Kind;

                var result = await transfer.ExportAsync(request, cancellationToken).ConfigureAwait(false);

                if (!result.IsSuccess || result.Value is null || !result.Value.Success)
                {
                    ExportDestination.Discard(path);
                    return Results.BadRequest(new ErrorDto("export_failed",
                        result.ErrorMessage ?? result.Value?.ErrorMessage ?? "Export failed."));
                }

                if (target is not null)
                    return await ExportDestination.CommitAsync(target, path, settings).ConfigureAwait(false);

                var downloadName = await BuildDownloadNameAsync(library, folderName, deckIds, extension, cancellationToken).ConfigureAwait(false);

                var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 64 * 1024,
                    FileOptions.DeleteOnClose | FileOptions.Asynchronous);
                return Results.File(stream, ContentTypeFor(extension), downloadName);
            }
            catch (Exception ex) when (target is not null && ex is IOException or UnauthorizedAccessException)
            {
                return ExportDestination.Failed(target, path, logger, LogCategory, ex);
            }
            catch (Exception)
            {
                ExportDestination.Discard(path);
                throw;
            }
        });
    }

    private static TransferUploadDto Described(
        string uploadId,
        string path,
        long sizeBytes,
        ImportExportCapability format,
        bool canImport,
        int? cardCount,
        IReadOnlyList<TransferWarningDto> warnings,
        PackageEvidenceDto? evidence = null) =>
        new(uploadId, Path.GetFileName(path), sizeBytes, format.FormatId, format.DisplayName, canImport, cardCount, warnings, evidence);

    // Shared by the upload route and the describe route so both return the same upload.
    private static async Task<IResult> DescribeStagedAsync(
        IImportExportCoordinator transfer,
        string uploadId,
        string path,
        long sizeBytes,
        ImportExportCapability format,
        CancellationToken cancellationToken)
    {
        var preview = await transfer.PreviewImportAsync(
                new ImportExportRequest
                {
                    ContentType = FlashcardsContentType,
                    // Named explicitly so the coordinator does not guess an adapter.
                    FormatId = format.FormatId,
                    FilePath = path,
                },
                cancellationToken)
            .ConfigureAwait(false);

        if (!preview.IsSuccess || preview.Value is null)
        {
            return Results.Ok(Described(uploadId, path, sizeBytes, format, canImport: false, cardCount: null,
                warnings: [TransferWarningDto.UploadPreviewFailed(preview.ErrorMessage)]));
        }

        int? cardCount = null;
        if (FormatsWithTrustedPreview.Contains(format.FormatId) &&
            preview.Value.DiscoveredCounts.TryGetValue(FlashcardsContentType, out var counted))
        {
            cardCount = counted;
        }

        return Results.Ok(Described(uploadId, path, sizeBytes, format,
            preview.Value.CanImport, cardCount, preview.Value.Warnings.Select(TransferWarningDto.FromModel).ToList(),
            preview.Value.Evidence is { } evidence ? PackageEvidenceDto.FromModel(evidence) : null));
    }

    private static ImportExportCapability? ResolveImportFormat(IImportExportCoordinator transfer, string? extension)
    {
        if (string.IsNullOrWhiteSpace(extension))
            return null;

        return transfer.GetCapabilities(FlashcardsContentType)
            .FirstOrDefault(c => c.SupportsImport &&
                c.Extensions.Any(ext => string.Equals(ext, extension, StringComparison.OrdinalIgnoreCase)));
    }

    private static async Task<int> CountCardsAsync(IFlashcardLibraryService library, CancellationToken cancellationToken)
    {
        var decks = await library.ListDecksAsync(cancellationToken).ConfigureAwait(false);
        return decks.Sum(deck => deck.TotalCards);
    }

    /// <summary>A folder or a single deck uses its own name and any other selection uses a generic one.</summary>
    private static async Task<string> BuildDownloadNameAsync(
        IFlashcardLibraryService library,
        string? folderName,
        IReadOnlyList<string> deckIds,
        string extension,
        CancellationToken cancellationToken)
    {
        var name = string.IsNullOrWhiteSpace(folderName) ? "flashcards" : folderName;
        if (folderName is null && deckIds.Count == 1)
        {
            var deck = await library.GetDeckAsync(deckIds[0], cancellationToken).ConfigureAwait(false);
            if (!string.IsNullOrWhiteSpace(deck?.Name))
                name = deck!.Name;
        }

        name = PortableFileName.ReplaceInvalidCharacters(name);

        // Trimmed again so a space that a trailing dot hid is also removed.
        name = name.Trim().Trim('.').Trim();
        return (string.IsNullOrWhiteSpace(name) || ReservedFileNames.IsReserved(name) ? "flashcards" : name) + extension;
    }

    private static string ContentTypeFor(string extension) => extension.ToLowerInvariant() switch
    {
        ".csv" => "text/csv",
        _ => "application/octet-stream",
    };
}
