using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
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
            IFormFile? file;
            try
            {
                (file, var refusal) = await UploadedFile.ReadAsync(request, TransferLimits.MaxRequestBytes, cancellationToken).ConfigureAwait(false);
                if (file is null)
                    return refusal!;
            }
            catch (BadHttpRequestException)
            {
                return Results.Json(
                    new ErrorDto("file_too_large", $"The file exceeds the {TransferLimits.MaxFileMegabytes} MB limit."),
                    statusCode: StatusCodes.Status413PayloadTooLarge);
            }

            if (TransferStagingStore.IsProfileBackup(file.FileName))
                return Results.BadRequest(new ErrorDto(
                    TransferStagingStore.ProfileBackupImportCode,
                    TransferStagingStore.ProfileBackupImportMessage));
            if (file.Length > TransferLimits.MaxFileBytes)
                return Results.BadRequest(new ErrorDto("file_too_large", $"The file exceeds the {TransferLimits.MaxFileMegabytes} MB limit."));

            var extension = Path.GetExtension(file.FileName);
            if (!string.Equals(extension, PackageExtension, StringComparison.OrdinalIgnoreCase))
                return Results.BadRequest(new ErrorDto("unsupported_format", $"'{extension}' files cannot be imported."));

            var (uploadId, path) = await UploadedFile.StageAsync(file, cancellationToken).ConfigureAwait(false);
            return Results.Ok(new PackageUploadDto(uploadId, Path.GetFileName(path), file.Length));
        });
    }
}
