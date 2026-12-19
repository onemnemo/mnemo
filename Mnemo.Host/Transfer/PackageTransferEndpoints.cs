using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Routing;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Transfer;

/// <summary>
/// Stages a .mnemo once for every module that reads it. Each module then describes and imports its own
/// part through its own transfer routes.
/// </summary>
public static class PackageTransferEndpoints
{
    private const string PackageExtension = ".mnemo";

    public static void MapPackageTransfer(this IEndpointRouteBuilder endpoints)
    {
        // The multipart body is read directly so no antiforgery filter is attached.
        endpoints.MapPost("/api/transfer/packages", async (HttpRequest request, CancellationToken cancellationToken) =>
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
            if (!string.Equals(extension, PackageExtension, StringComparison.OrdinalIgnoreCase))
                return Results.BadRequest(new ErrorDto("unsupported_format", $"'{extension}' files cannot be imported."));

            TransferStagingStore.SweepStale();
            var (uploadId, path) = TransferStagingStore.CreateUpload(file.FileName);
            try
            {
                await using (var stream = File.Create(path))
                    await file.CopyToAsync(stream, cancellationToken).ConfigureAwait(false);
            }
            catch (Exception)
            {
                TransferStagingStore.DeleteUpload(uploadId);
                throw;
            }

            return Results.Ok(new PackageUploadDto(uploadId, Path.GetFileName(path), file.Length));
        });
    }
}
