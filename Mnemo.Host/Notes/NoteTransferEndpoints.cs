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
using Mnemo.Host.Trash;
using Mnemo.Host.Assets;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.ImportExport;
using Mnemo.Infrastructure.Services.Databases.Persistence;

namespace Mnemo.Host.Notes;

// Markdown holds one note with no id so the export route refuses a selection in that format.
public static class NoteTransferEndpoints
{
    private const string NotesContentType = "notes";
    private const string LogCategory = "Notes.Transfer";

    private const string MarkdownFormatId = "notes.markdown";

    private const int MaxBatchFiles = 50;

    public static void MapNoteTransfer(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/notes/transfer/formats", (IImportExportCoordinator transfer) =>
                transfer.GetCapabilities(NotesContentType).Select(TransferFormatDto.FromModel).ToList())
            .RequireNotesMigrated();

        MapUploads(endpoints);
        MapImport(endpoints);
        MapExport(endpoints);
    }

    private static void MapUploads(IEndpointRouteBuilder endpoints)
    {
        // No antiforgery filter is attached since the loopback binding and bearer token are the security boundary.
        endpoints.MapPost("/api/notes/transfer/uploads", async (
                HttpRequest request,
                IImportExportCoordinator transfer,
                CancellationToken cancellationToken) =>
            {
                if (!request.HasFormContentType)
                    return Results.BadRequest(new ErrorDto("invalid_upload", "Expected a multipart form upload."));

                // Kestrel's default limits are too small for a note package with images.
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
            })
            .RequireNotesMigrated();

        // Staged apart from the notes since only the images a note links to are stored.
        endpoints.MapPost("/api/notes/transfer/images", async (HttpRequest request, CancellationToken cancellationToken) =>
            {
                if (!request.HasFormContentType)
                    return Results.BadRequest(new ErrorDto("invalid_upload", "Expected a multipart form upload."));

                var form = await request.ReadFormAsync(cancellationToken).ConfigureAwait(false);
                var file = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
                if (file is null || file.Length == 0)
                    return Results.BadRequest(new ErrorDto("empty_upload", "No file was uploaded."));
                if (file.Length > ImageContentType.MaxImageBytes)
                    return Results.BadRequest(new ErrorDto("file_too_large", "The image exceeds the 20 MB limit."));

                var extension = Path.GetExtension(file.FileName);
                if (!ManagedAssetStore.ImageExtensions.Contains(extension) && !string.Equals(extension, ".svg", StringComparison.OrdinalIgnoreCase))
                    return Results.BadRequest(new ErrorDto("unsupported_image", $"'{extension}' files cannot be imported."));

                var (uploadId, path) = TransferStagingStore.CreateUpload(file.FileName);
                try
                {
                    await using var stream = File.Create(path);
                    await file.CopyToAsync(stream, cancellationToken).ConfigureAwait(false);
                }
                catch (Exception)
                {
                    TransferStagingStore.DeleteUpload(uploadId);
                    throw;
                }

                return Results.Ok(new NoteTransferImageDto(uploadId));
            })
            .RequireNotesMigrated();

        endpoints.MapDescribeStaged("/api/notes/transfer/uploads/{uploadId}/describe", NotesContentType, ResolveImportFormat, DescribeStagedAsync)
            .RequireNotesMigrated();

        // Frees the staged bytes now rather than at the next sweep.
        endpoints.MapDelete("/api/notes/transfer/uploads/{uploadId}", (string uploadId) =>
            {
                TransferStagingStore.Consume(uploadId, NotesContentType);
                return Results.NoContent();
            })
            .RequireNotesMigrated();
    }

    private static void MapImport(IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/notes/transfer/import", async (
                NoteTransferImportDto body,
                IImportExportCoordinator transfer,
                INoteFolderService folders,
                INoteService noteService,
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

                var targetFolderId = string.IsNullOrWhiteSpace(body.TargetFolderId) ? null : body.TargetFolderId.Trim();

                // Checked before any staged file is consumed since a note in a missing folder never shows.
                if (targetFolderId is not null)
                {
                    var known = await folders.GetAllFoldersAsync().ConfigureAwait(false);
                    if (!known.Any(f => f.FolderId == targetFolderId))
                        return Results.BadRequest(new ErrorDto("unknown_folder", $"No note folder '{targetFolderId}'."));
                }

                var paths = new NoteFolderPathResolver(folders, targetFolderId);
                var images = new VaultImageIndex((body.Images ?? new Dictionary<string, string>())
                    .Select(image => (RelativePath: image.Value, FilePath: TransferStagingStore.ResolveUpload(image.Key)))
                    .Where(image => image.RelativePath is not null && image.FilePath is not null)
                    .Select(image => (image.RelativePath, image.FilePath!)));
                // Adapters do not name notes so a one-file import finds its note by its new id.
                var notesBefore = uploadIds.Count == 1
                    ? (await noteService.GetAllNoteSummariesAsync().ConfigureAwait(false))
                        .Select(note => note.NoteId)
                        .ToHashSet(StringComparer.Ordinal)
                    : null;
                var succeeded = 0;
                var importedNotes = 0;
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
                            TransferStagingStore.Consume(uploadId, NotesContentType);
                            errors.Add("ImportFileTypeUnsupported", name, "Not a supported file type.");
                            continue;
                        }

                        try
                        {
                            var fileFolderId = targetFolderId;
                            string? folderPath = null;
                            if (body.FolderPaths?.TryGetValue(uploadId, out folderPath) == true)
                            {
                                var (resolved, folderError) = await paths.ResolveAsync(folderPath).ConfigureAwait(false);
                                if (folderError is not null)
                                {
                                    errors.Add("ImportFileFailed", name, $"Folder path not resolved: {folderError}");
                                    continue;
                                }
                                fileFolderId = resolved;
                            }

                            var request = new ImportExportRequest
                            {
                                ContentType = NotesContentType,
                                FormatId = format.FormatId,
                                FilePath = path,
                            };
                            request.Options[ImportExportOptionKeys.ConflictPolicy] = policy;
                            if (fileFolderId is not null)
                                request.Options[ImportExportOptionKeys.TargetFolderId] = fileFolderId;
                            if (!string.IsNullOrWhiteSpace(folderPath))
                                request.Options[ImportExportOptionKeys.SourceFolder] = folderPath;
                            request.Options[ImportExportOptionKeys.VaultImages] = images;

                            // Not the request token since a cancel would leave the corpus with part of a file.
                            var result = await transfer.ImportAsync(request, CancellationToken.None).ConfigureAwait(false);
                            var value = result.Value;
                            if (!result.IsSuccess || value is null || !value.Success)
                            {
                                errors.Add(value?.ErrorKey ?? "ImportFileFailed", name, result.ErrorMessage ?? value?.ErrorMessage ?? "Import failed.");
                                continue;
                            }

                            succeeded++;
                            // Both adapters count notes the same way so no before and after scan is needed.
                            if (value.ProcessedCounts.TryGetValue(NotesContentType, out var notes))
                                importedNotes += notes;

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
                            TransferStagingStore.Consume(uploadId, NotesContentType);
                        }
                    }
                }
                finally
                {
                    foreach (var leftover in pending)
                        TransferStagingStore.Consume(leftover, NotesContentType);
                }

                // The notification groups repeats while the app log keeps the full list.
                await InboxSources.ImportFailedAsync(inbox, logger, errors.Log).ConfigureAwait(false);
                TransferWarningLog.Log(logger, LogCategory, warnings);

                string? openNoteId = null;
                if (notesBefore is not null && importedNotes == 1)
                {
                    var created = (await noteService.GetAllNoteSummariesAsync().ConfigureAwait(false))
                        .Select(note => note.NoteId)
                        .Where(id => !notesBefore.Contains(id))
                        .ToList();
                    if (created.Count == 1)
                        openNoteId = created[0];
                }

                return Results.Ok(new NoteTransferImportResultDto(
                    succeeded,
                    uploadIds.Count - succeeded,
                    Math.Max(0, importedNotes),
                    warnings,
                    errors.Wire,
                    openNoteId));
            })
            .RequireNotesMigrated().RequireLibraryReady().RequireTrash();
    }

    /// <summary>The row note ids of each database by the note that holds the database.</summary>
    private static async Task<ILookup<string, string>> RowsByHostAsync(IDatabaseStore databases, CancellationToken cancellationToken)
    {
        var hosts = (await databases.ListAsync(cancellationToken).ConfigureAwait(false))
            .ToDictionary(database => database.Id, database => database.HostNoteId, StringComparer.Ordinal);
        var rows = await databases.ListRowDatabaseIdsAsync(cancellationToken).ConfigureAwait(false);
        return rows
            .Where(row => hosts.ContainsKey(row.Value))
            .ToLookup(row => hosts[row.Value], row => row.Key, StringComparer.Ordinal);
    }

    private static void MapExport(IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/notes/transfer/export", async (
                NoteTransferExportDto body,
                IImportExportCoordinator transfer,
                INoteService notes,
                INoteFolderService folders,
                ExportGrants grants,
                ISettingsService settings,
                ILoggerService logger,
                [FromServices] IDatabaseStore? databases,
                CancellationToken cancellationToken) =>
            {
                var noteIds = (body.NoteIds ?? []).Where(id => !string.IsNullOrWhiteSpace(id)).Distinct(StringComparer.Ordinal).ToArray();
                var folderIds = (body.FolderIds ?? []).Where(id => !string.IsNullOrWhiteSpace(id)).Distinct(StringComparer.Ordinal).ToArray();
                if (noteIds.Length == 0 && folderIds.Length == 0)
                    return Results.BadRequest(new ErrorDto("no_notes", "No notes were selected to export."));

                var format = transfer.GetCapabilities(NotesContentType)
                    .FirstOrDefault(c => c.SupportsExport && string.Equals(c.FormatId, body.FormatId, StringComparison.OrdinalIgnoreCase));
                if (format is null)
                    return Results.BadRequest(new ErrorDto("unsupported_format", $"'{body.FormatId}' is not an export format."));

                var isMarkdown = string.Equals(format.FormatId, MarkdownFormatId, StringComparison.OrdinalIgnoreCase);
                if (isMarkdown && (noteIds.Length != 1 || folderIds.Length > 0))
                    return Results.BadRequest(new ErrorDto("markdown_single_note",
                        "Markdown exports one note at a time. Use the package format for a selection."));

                // Markdown needs the note itself since it has no id to resolve later.
                object payload;
                string? downloadTitle = null;
                if (isMarkdown)
                {
                    var note = await notes.GetNoteAsync(noteIds[0]).ConfigureAwait(false);
                    if (note is null)
                        return Results.NotFound(new ErrorDto("unknown_note", $"No note '{noteIds[0]}'."));
                    payload = note;
                    downloadTitle = note.Title;
                }
                else
                {
                    var allFolders = (await folders.GetAllFoldersAsync().ConfigureAwait(false)).ToList();
                    if (folderIds.FirstOrDefault(id => allFolders.All(f => f.FolderId != id)) is { } unknown)
                        return Results.BadRequest(new ErrorDto("unknown_folder", $"No note folder '{unknown}'."));

                    var summaries = await notes.GetAllNoteSummariesAsync().ConfigureAwait(false);
                    var expanded = NoteExportScope.Expand(
                        summaries,
                        allFolders,
                        noteIds,
                        folderIds,
                        databases is null ? null : await RowsByHostAsync(databases, cancellationToken).ConfigureAwait(false));
                    if (expanded.Count == 0)
                        return Results.BadRequest(new ErrorDto("no_notes", "No notes were selected to export."));

                    payload = new PackageSelection(expanded, folderIds);
                    if (folderIds.Length == 1)
                        downloadTitle = allFolders.First(f => f.FolderId == folderIds[0]).Name;
                    else if (folderIds.Length == 0 && noteIds.Length == 1)
                        downloadTitle = summaries.FirstOrDefault(n => n.NoteId == noteIds[0])?.Title;
                }

                if (ExportDestination.Claim(body.Grant, grants, out var target) is { } refusal)
                    return refusal;

                var extension = format.Extensions.FirstOrDefault() ?? ".mnemo";
                var path = ExportDestination.PathFor(target, extension);
                try
                {
                    var result = await transfer.ExportAsync(
                            new ImportExportRequest
                            {
                                ContentType = NotesContentType,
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

                    var downloadName = BuildDownloadName(downloadTitle, extension);

                    // DeleteOnClose ties cleanup to the response so the staged copy lives until it is sent.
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
                    // Nothing else deletes this file if the export throws.
                    ExportDestination.Discard(path);
                    throw;
                }
            })
            .RequireNotesMigrated();
    }

    private static NoteTransferUploadDto Described(
        string uploadId,
        string path,
        long sizeBytes,
        ImportExportCapability format,
        bool canImport,
        int? noteCount,
        IReadOnlyList<TransferWarningDto> warnings,
        PackageEvidenceDto? evidence = null) =>
        new(uploadId, Path.GetFileName(path), sizeBytes, format.FormatId, format.DisplayName, canImport, noteCount, warnings, evidence);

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
                    ContentType = NotesContentType,
                    // Named so the coordinator does not guess the adapter from the extension.
                    FormatId = format.FormatId,
                    FilePath = path,
                },
                cancellationToken)
            .ConfigureAwait(false);

        // Reported rather than rejected so the dialog can list the file with its reason.
        if (!preview.IsSuccess || preview.Value is null)
        {
            return Results.Ok(Described(uploadId, path, sizeBytes, format, canImport: false, noteCount: null,
                warnings: [TransferWarningDto.UploadPreviewFailed(preview.ErrorMessage)]));
        }

        // A package reads its manifest and markdown is always one note so the count is accurate.
        int? noteCount = preview.Value.DiscoveredCounts.TryGetValue(NotesContentType, out var counted)
            ? counted
            : null;

        return Results.Ok(Described(uploadId, path, sizeBytes, format,
            preview.Value.CanImport, noteCount, preview.Value.Warnings.Select(TransferWarningDto.FromModel).ToList(),
            preview.Value.Evidence is { } evidence ? PackageEvidenceDto.FromModel(evidence) : null));
    }

    private static ImportExportCapability? ResolveImportFormat(IImportExportCoordinator transfer, string? extension)
    {
        if (string.IsNullOrWhiteSpace(extension))
            return null;

        return transfer.GetCapabilities(NotesContentType)
            .FirstOrDefault(c => c.SupportsImport &&
                c.Extensions.Any(ext => string.Equals(ext, extension, StringComparison.OrdinalIgnoreCase)));
    }

    private static string BuildDownloadName(string? title, string extension)
    {
        var name = string.IsNullOrWhiteSpace(title) ? "notes" : title;

        name = PortableFileName.ReplaceInvalidCharacters(name);

        // A space that a trailing dot hid is removed by the second trim.
        name = name.Trim().Trim('.').Trim();
        return (string.IsNullOrWhiteSpace(name) || ReservedFileNames.IsReserved(name) ? "notes" : name) + extension;
    }

    private static string ContentTypeFor(string extension) => extension.ToLowerInvariant() switch
    {
        ".md" => "text/markdown",
        _ => "application/octet-stream",
    };
}
