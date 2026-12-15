using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Services.Sync;
using Mnemo.Host.Assets;
using Mnemo.Host.Contracts;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services;

namespace Mnemo.Host.Mindmap;

// Deleting an image element never deletes its file because undo can restore it.
public static class MindmapAssetEndpoints
{
    public static void MapMindmapAssets(this IEndpointRouteBuilder endpoints)
    {
        // No antiforgery filter is attached since the loopback binding and bearer token are the security boundary.
        endpoints.MapPost("/api/mindmaps/assets", async (HttpRequest request, SharedImageStore images, CancellationToken cancellationToken) =>
        {
            // Only browser-renderable types since a TIFF would upload and draw as a broken image.
            if (!request.HasFormContentType)
                return Results.BadRequest(new ErrorDto("invalid_upload", "Expected a multipart form upload."));

            var form = await request.ReadFormAsync(cancellationToken).ConfigureAwait(false);
            var file = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
            if (file is null || file.Length == 0)
                return Results.BadRequest(new ErrorDto("empty_upload", "No file was uploaded."));
            if (file.Length > ManagedAssetStore.MaxFileBytes)
                return Results.BadRequest(new ErrorDto("file_too_large", "The image exceeds the 20 MB limit."));

            var extension = ManagedAssetStore.SanitizeExtension(file.FileName);
            if (!ManagedAssetStore.ImageExtensions.Contains(extension))
                return Results.BadRequest(new ErrorDto("unsupported_image", "Only PNG, JPEG, GIF, WebP and BMP images can be placed on a map."));

            string assetId;
            try
            {
                await using var content = file.OpenReadStream();
                assetId = await images.SaveAsync(content, extension, cancellationToken).ConfigureAwait(false);
            }
            catch (InvalidDataException)
            {
                return Results.BadRequest(new ErrorDto("unsupported_image", "The file does not contain the image data its name claims."));
            }

            return Results.Ok(new MindmapAssetDto(assetId, file.Length));
        });

        endpoints.MapGet("/api/mindmaps/assets/{assetId}", (string assetId, HttpResponse response, MindmapAssets assets, [FromServices] ISyncPendingAssets? pending = null) =>
        {
            var path = assets.Locate(assetId);
            if (path is null)
                return PendingImageResults.Placeholder(response, assetId, pending) ?? Results.NotFound();

            return ImageFileResults.Revalidated(response, path);
        });
    }
}
