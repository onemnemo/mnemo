using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Lifecycle;

// A browser download link cannot report the write result.
public static class ExportFileEndpoints
{
    private const string LogCategory = "App.Export";

    public static void MapExportFile(this IEndpointRouteBuilder endpoints)
    {
        // The last export folder is a better default than anything the app could pick.
        endpoints.MapGet("/api/app/export-folders", async (ISettingsService settings, NativeFileDialogs dialogs) =>
            new ExportFoldersDto(dialogs.IsAvailable, await ExportFolders.ListAsync(settings).ConfigureAwait(false)));

        // Only the host can write to a path a native chooser returns.
        endpoints.MapPost("/api/app/export-file/target", async (
            ExportSaveTargetRequest? body,
            NativeFileDialogs dialogs,
            ExportGrants grants,
            ISettingsService settings) =>
        {
            if (!dialogs.IsAvailable)
                return Results.Ok(new ExportSaveTargetDto(Available: false, Path: null));

            var fileName = body?.FileName?.Trim();
            if (string.IsNullOrEmpty(fileName) || Path.GetFileName(fileName) != fileName)
                return Results.BadRequest(new ErrorDto("invalid_file_name", "That file name cannot be used."));

            var title = string.IsNullOrWhiteSpace(body?.Title) ? "Save as" : body!.Title!.Trim();
            var folders = await ExportFolders.ListAsync(settings).ConfigureAwait(false);
            var chosen = await dialogs.PickSaveFileAsync(title, folders.FirstOrDefault(), fileName).ConfigureAwait(false);

            // A dismissed dialog is not an error.
            if (string.IsNullOrWhiteSpace(chosen))
                return Results.Ok(new ExportSaveTargetDto(Available: true, Path: null));

            // The extension is added here so the grant names the file that gets written.
            if (!ExportTarget.TryResolvePath(chosen, Path.GetExtension(fileName), out var target, out var error))
                return Results.BadRequest(new ErrorDto(error, "That destination cannot be written to."));

            // Appending an extension moves the write to a name the chooser never confirmed.
            var appended = !string.Equals(target!.FullPath, Path.GetFullPath(chosen!), StringComparison.Ordinal);
            var confirmOverwrite = appended && File.Exists(target.FullPath);

            return Results.Ok(new ExportSaveTargetDto(
                Available: true,
                Path: target.FullPath,
                Grant: grants.Issue(target),
                ConfirmOverwrite: confirmOverwrite));
        });

        endpoints.MapPost("/api/app/export-file", async (
            HttpRequest request,
            ExportGrants grants,
            ISettingsService settings,
            ILoggerService logger,
            CancellationToken cancellationToken) =>
        {
            if (!request.HasFormContentType)
                return Results.BadRequest(new ErrorDto("invalid_upload", "Expected a multipart form upload."));

            // Kestrel's default 30 MB body limit is too small for an export with images.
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

            // The write goes only where the grant points so a request cannot choose the path.
            if (!grants.TryConsume(form["grant"], out var target))
                return Results.BadRequest(new ErrorDto("unknown_grant", "That destination was not chosen, or the choice has lapsed."));

            var file = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
            if (file is null)
                return Results.BadRequest(new ErrorDto("empty_upload", "No file was uploaded."));
            if (file.Length > TransferLimits.MaxFileBytes)
                return Results.BadRequest(new ErrorDto("file_too_large", $"The file exceeds the {TransferLimits.MaxFileMegabytes} MB limit."));

            var pending = string.Empty;
            try
            {
                pending = ExportDestination.PathFor(target);
                await using (var destination = new FileStream(
                    pending, FileMode.Create, FileAccess.Write, FileShare.None, bufferSize: 81920, useAsync: true))
                {
                    await using var source = file.OpenReadStream();
                    await source.CopyToAsync(destination, cancellationToken).ConfigureAwait(false);
                }

                return await ExportDestination.CommitAsync(target!, pending, settings).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                // A cancelled request is not a write failure so it is rethrown.
                ExportDestination.Discard(pending);
                throw;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                return ExportDestination.Failed(target!, pending, logger, LogCategory, ex);
            }
        });
    }
}
