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
using Mnemo.Host.Flashcards;

namespace Mnemo.Host.Mindmap;

public static class MindmapTransferEndpoints
{
    private const string MindmapsContentType = "mindmaps";
    private const string LogCategory = "Mindmap.Transfer";

    private const int MaxBatchFiles = 50;

    public static void MapMindmapTransfer(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/mindmaps/transfer/formats", (IImportExportCoordinator transfer) =>
            transfer.GetCapabilities(MindmapsContentType).Select(TransferFormatDto.FromModel).ToList());

        MapUploads(endpoints);
        MapImport(endpoints);
        MapExport(endpoints);
    }

    private static void MapUploads(IEndpointRouteBuilder endpoints)
    {
        // No antiforgery filter is attached since the loopback binding and bearer token are the security boundary.
        endpoints.MapPost("/api/mindmaps/transfer/uploads", async (
            HttpRequest request,
            IImportExportCoordinator transfer,
            CancellationToken cancellationToken) =>
        {
            if (!request.HasFormContentType)
                return Results.BadRequest(new ErrorDto("invalid_upload", "Expected a multipart form upload."));

            // Kestrel's default limits are too small for a package of map images and would return a 500 first.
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
                // Deleted when the preview throws since nothing else would remove it.
                TransferStagingStore.DeleteUpload(uploadId);
                throw;
            }
        });

        endpoints.MapDescribeStaged("/api/mindmaps/transfer/uploads/{uploadId}/describe", MindmapsContentType, ResolveImportFormat, DescribeStagedAsync);

        // Frees the staged bytes now rather than at the next sweep.
        endpoints.MapDelete("/api/mindmaps/transfer/uploads/{uploadId}", (string uploadId) =>
        {
            TransferStagingStore.Consume(uploadId, MindmapsContentType);
            return Results.NoContent();
        });
    }

    private static void MapImport(IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/mindmaps/transfer/import", async (
            MindmapTransferImportDto body,
            IImportExportCoordinator transfer,
            IMindmapService mindmaps,
            [FromServices] IInboxService? inbox,
            ILoggerService logger,
            CancellationToken cancellationToken) =>
        {
            // Deduplicated first since importing consumes the staged bytes.
            var uploadIds = (body.UploadIds ?? []).Distinct(StringComparer.Ordinal).ToList();
            if (uploadIds.Count == 0)
                return Results.BadRequest(new ErrorDto("no_uploads", "No files were selected to import."));
            if (uploadIds.Count > MaxBatchFiles)
                return Results.BadRequest(new ErrorDto("too_many_files", $"At most {MaxBatchFiles} files can be imported at once."));

            // Rejected rather than defaulted since an unknown policy would otherwise map to KeepBoth.
            var policy = ImportConflictPolicy.KeepBoth;
            if (!string.IsNullOrWhiteSpace(body.ConflictPolicy) &&
                !Enum.TryParse(body.ConflictPolicy, ignoreCase: true, out policy))
            {
                return Results.BadRequest(new ErrorDto("invalid_conflict_policy",
                    $"'{body.ConflictPolicy}' is not a conflict policy."));
            }

            // Checked before any staged file is consumed so no map lands under a missing folder.
            var targetFolderId = string.IsNullOrWhiteSpace(body.TargetFolderId) ? null : body.TargetFolderId.Trim();
            if (targetFolderId is not null)
            {
                var known = await mindmaps.GetFoldersAsync(cancellationToken).ConfigureAwait(false);
                if (!known.IsSuccess || known.Value is null)
                    return Results.Problem(known.ErrorMessage ?? "The mindmap folders could not be read.");
                if (!known.Value.Any(f => f.Id == targetFolderId))
                    return Results.BadRequest(new ErrorDto("unknown_folder", $"No mindmap folder '{targetFolderId}'."));
            }

            var succeeded = 0;
            var importedMaps = 0;
            var warnings = new List<TransferWarningDto>();
            var errors = new ImportErrors();

            // Every id is accounted for even on an early exit. No staged file is left behind.
            var pending = new HashSet<string>(uploadIds, StringComparer.Ordinal);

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
                        TransferStagingStore.Consume(uploadId, MindmapsContentType);
                        errors.Add("ImportFileTypeUnsupported", name, "Not a supported file type.");
                        continue;
                    }

                    try
                    {
                        var request = new ImportExportRequest
                        {
                            ContentType = MindmapsContentType,
                            FormatId = format.FormatId,
                            FilePath = path,
                        };
                        request.Options[ImportExportOptionKeys.ConflictPolicy] = policy;
                        if (targetFolderId is not null)
                            request.Options[ImportExportOptionKeys.TargetFolderId] = targetFolderId;

                        // Not the request token since a cancel would leave the library with part of a package.
                        var result = await transfer.ImportAsync(request, CancellationToken.None).ConfigureAwait(false);
                        var value = result.Value;
                        if (!result.IsSuccess || value is null || !value.Success)
                        {
                            errors.Add(value?.ErrorKey ?? "ImportFileFailed", name, result.ErrorMessage ?? value?.ErrorMessage ?? "Import failed.");
                            continue;
                        }

                        succeeded++;
                        if (value.ProcessedCounts.TryGetValue(MindmapsContentType, out var maps))
                            importedMaps += maps;

                        // Passed as a parameter so the sentence still reads correctly once translated.
                        warnings.AddRange(value.Warnings.Select(warning => TransferWarningDto.FromModel(warning).WithFileName(name)));
                    }
                    catch (Exception ex)
                    {
                        // One bad file must not discard the results of the files around it.
                        errors.Add("ImportFileFailed", name, $"{ex.GetType().Name}: {ex.Message}");
                    }
                    finally
                    {
                        // Consumed either way since a failed file fails the same way on retry.
                        pending.Remove(uploadId);
                        TransferStagingStore.Consume(uploadId, MindmapsContentType);
                    }
                }
            }
            finally
            {
                foreach (var leftover in pending)
                    TransferStagingStore.Consume(leftover, MindmapsContentType);
            }

            // The notification groups repeats while the app log keeps the full list.
            await InboxSources.ImportFailedAsync(inbox, logger, errors.Log).ConfigureAwait(false);
            TransferWarningLog.Log(logger, LogCategory, warnings);

            return Results.Ok(new MindmapTransferImportResultDto(
                succeeded,
                uploadIds.Count - succeeded,
                Math.Max(0, importedMaps),
                warnings,
                errors.Wire));
        }).RequireLibraryReady();
    }

    private static void MapExport(IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/mindmaps/transfer/export", async (
            MindmapTransferExportDto body,
            IImportExportCoordinator transfer,
            IMindmapService maps,
            ExportGrants grants,
            ISettingsService settings,
            ILoggerService logger,
            CancellationToken cancellationToken) =>
        {
            var mapIds = (body.MapIds ?? []).Where(id => !string.IsNullOrWhiteSpace(id)).Distinct(StringComparer.Ordinal).ToArray();
            var folderIds = (body.FolderIds ?? []).Where(id => !string.IsNullOrWhiteSpace(id)).Distinct(StringComparer.Ordinal).ToArray();
            if (mapIds.Length == 0 && folderIds.Length == 0)
                return Results.BadRequest(new ErrorDto("no_maps", "No mindmaps were selected to export."));

            var format = transfer.GetCapabilities(MindmapsContentType)
                .FirstOrDefault(c => c.SupportsExport && string.Equals(c.FormatId, body.FormatId, StringComparison.OrdinalIgnoreCase));
            if (format is null)
                return Results.BadRequest(new ErrorDto("unsupported_format", $"'{body.FormatId}' is not an export format."));

            object payload = mapIds;
            string? singleTitle = null;
            if (folderIds.Length > 0)
            {
                var folderResult = await maps.GetFoldersAsync(cancellationToken).ConfigureAwait(false);
                if (!folderResult.IsSuccess || folderResult.Value is not { } folders)
                    return Results.BadRequest(new ErrorDto("export_failed", folderResult.ErrorMessage ?? "Export failed."));
                if (folderIds.FirstOrDefault(id => folders.All(f => f.Id != id)) is { } unknown)
                    return Results.BadRequest(new ErrorDto("unknown_folder", $"No mindmap folder '{unknown}'."));

                var subtree = FolderSubtree.Of(folders, f => f.Id, f => f.ParentId, folderIds);
                // The document library omits damaged maps. Keep their ids so the export can refuse an incomplete folder.
                var summaries = await maps.ListAsync(cancellationToken).ConfigureAwait(false);
                if (!summaries.IsSuccess || summaries.Value is not { } library)
                    return Results.BadRequest(new ErrorDto("export_failed", summaries.ErrorMessage ?? "Export failed."));
                mapIds = mapIds
                    .Concat(library.Where(e => e.FolderId is { } folder && subtree.Contains(folder)).Select(e => e.Id))
                    .Distinct(StringComparer.Ordinal)
                    .ToArray();
                if (mapIds.Length == 0)
                    return Results.BadRequest(new ErrorDto("no_maps", "No mindmaps were selected to export."));

                payload = new PackageSelection(mapIds, folderIds);
                if (folderIds.Length == 1)
                    singleTitle = folders.First(f => f.Id == folderIds[0]).Name;
            }
            else if (mapIds.Length == 1)
            {
                // Headers are enough since only the title is needed for the name.
                var summaries = await maps.ListAsync(cancellationToken).ConfigureAwait(false);
                singleTitle = summaries.Value?.FirstOrDefault(summary => summary.Id == mapIds[0])?.Title;
            }

            if (ExportDestination.Claim(body.Grant, grants, out var target) is { } refusal)
                return refusal;

            var extension = format.Extensions.FirstOrDefault() ?? ".mnemo";
            var path = string.Empty;
            try
            {
                path = ExportDestination.PathFor(target, extension);
                var result = await transfer.ExportAsync(
                        new ImportExportRequest
                        {
                            ContentType = MindmapsContentType,
                            FormatId = format.FormatId,
                            FilePath = path,
                            Payload = payload,
                        },
                        cancellationToken)
                    .ConfigureAwait(false);

                if (!result.IsSuccess || result.Value is null || !result.Value.Success)
                {
                    ExportDestination.Discard(path);
                    return Results.BadRequest(new ErrorDto("export_failed",
                        result.ErrorMessage ?? result.Value?.ErrorMessage ?? "Export failed."));
                }

                if (target is not null)
                    return await ExportDestination.CommitAsync(target, path, settings).ConfigureAwait(false);

                // DeleteOnClose ties cleanup to the response so the staged copy lives until it is sent.
                var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 64 * 1024,
                    FileOptions.DeleteOnClose | FileOptions.Asynchronous);
                return Results.File(stream, "application/octet-stream", BuildDownloadName(singleTitle, extension));
            }
            catch (Exception ex) when (target is not null && ex is IOException or UnauthorizedAccessException)
            {
                return ExportDestination.Failed(target, path, logger, LogCategory, ex);
            }
            catch (Exception)
            {
                // Nothing else deletes this file if the export throws.
                ExportDestination.Discard(path);
                throw;
            }
        });
    }

    private static MindmapTransferUploadDto Described(
        string uploadId,
        string path,
        long sizeBytes,
        ImportExportCapability format,
        bool canImport,
        int? mapCount,
        IReadOnlyList<TransferWarningDto> warnings,
        PackageEvidenceDto? evidence = null) =>
        new(uploadId, Path.GetFileName(path), sizeBytes, format.FormatId, format.DisplayName, canImport, mapCount, warnings, evidence);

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
                    ContentType = MindmapsContentType,
                    // Named so the coordinator does not guess the adapter from the extension. A .mnemo package can
                    // hold notes or cards.
                    FormatId = format.FormatId,
                    FilePath = path,
                },
                cancellationToken)
            .ConfigureAwait(false);

        // Reported rather than rejected so the dialog can list the file with its reason.
        if (!preview.IsSuccess || preview.Value is null)
        {
            return Results.Ok(Described(uploadId, path, sizeBytes, format, canImport: false, mapCount: null,
                warnings: [TransferWarningDto.UploadPreviewFailed(preview.ErrorMessage)]));
        }

        int? mapCount = preview.Value.DiscoveredCounts.TryGetValue(MindmapsContentType, out var counted)
            ? counted
            : null;

        return Results.Ok(Described(uploadId, path, sizeBytes, format,
            preview.Value.CanImport, mapCount, preview.Value.Warnings.Select(TransferWarningDto.FromModel).ToList(),
            preview.Value.Evidence is { } evidence ? PackageEvidenceDto.FromModel(evidence) : null));
    }

    private static ImportExportCapability? ResolveImportFormat(IImportExportCoordinator transfer, string? extension)
    {
        if (string.IsNullOrWhiteSpace(extension))
            return null;

        return transfer.GetCapabilities(MindmapsContentType)
            .FirstOrDefault(c => c.SupportsImport &&
                c.Extensions.Any(ext => string.Equals(ext, extension, StringComparison.OrdinalIgnoreCase)));
    }

    private static string BuildDownloadName(string? singleTitle, string extension)
    {
        var name = string.IsNullOrWhiteSpace(singleTitle) ? "mindmaps" : singleTitle!;

        name = PortableFileName.ReplaceInvalidCharacters(name);

        // A space that a trailing dot hid is removed by the second trim.
        name = name.Trim().Trim('.').Trim();
        return (string.IsNullOrWhiteSpace(name) || ReservedFileNames.IsReserved(name) ? "mindmaps" : name) + extension;
    }
}
