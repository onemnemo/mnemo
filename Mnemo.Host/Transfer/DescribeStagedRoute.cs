using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Transfer;

internal static class DescribeStagedRoute
{
    /// <summary>
    /// Describes a package that was uploaded once to /api/transfer/packages so each module can import its own part.
    /// The module holds a claim on the upload from here until it consumes it.
    /// </summary>
    public static RouteHandlerBuilder MapDescribeStaged(
        this IEndpointRouteBuilder endpoints,
        string route,
        string contentType,
        Func<IImportExportCoordinator, string?, ImportExportCapability?> resolveFormat,
        Func<IImportExportCoordinator, string, string, long, ImportExportCapability, CancellationToken, Task<IResult>> describe) =>
        endpoints.MapPost(route, async (
            string uploadId,
            IImportExportCoordinator transfer,
            CancellationToken cancellationToken) =>
        {
            if (TransferStagingStore.ResolveUpload(uploadId) is not { } path || !TransferStagingStore.Claim(uploadId, contentType))
                return Results.NotFound(new ErrorDto("upload_gone", "The file is no longer staged."));

            var format = resolveFormat(transfer, Path.GetExtension(path));
            if (format is null)
            {
                TransferStagingStore.Consume(uploadId, contentType);
                return Results.BadRequest(new ErrorDto("unsupported_format", $"'{Path.GetExtension(path)}' files cannot be imported."));
            }

            try
            {
                return await describe(transfer, uploadId, path, new FileInfo(path).Length, format, cancellationToken).ConfigureAwait(false);
            }
            catch (Exception)
            {
                // Other modules may still read the package. Only the claim of this module is dropped.
                TransferStagingStore.Unclaim(uploadId, contentType);
                throw;
            }
        });
}
