using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Services.Sync;
using Mnemo.Host.Assets;
using Mnemo.Host.Contracts;
using Mnemo.Host.Web;
using Mnemo.Infrastructure.Services;

namespace Mnemo.Host.Flashcards;

/// <summary>The image cookie stands in for the bearer token on the GET.</summary>
/// <remarks>Uploading is separate from saving the card. An unsaved upload leaves an orphan file.</remarks>
public static class CardAssetEndpoints
{
    /// <summary>The file limit plus room for the multipart framing around it.</summary>
    internal const long MaxRequestBytes = FlashcardAssetStore.MaxFileBytes + (1L * 1024 * 1024);

    public static void MapFlashcardAssets(this IEndpointRouteBuilder endpoints)
    {
        // Loopback binding and the bearer token are the security boundary because no antiforgery filter runs.
        endpoints.MapPost("/api/flashcards/assets", async (HttpRequest request, SharedImageStore images, CancellationToken cancellationToken) =>
        {
            // Kestrel would otherwise reset the connection, so the limit is set just above the file cap.
            var sizeLimit = request.HttpContext.Features.Get<IHttpMaxRequestBodySizeFeature>();
            if (sizeLimit is { IsReadOnly: false })
                sizeLimit.MaxRequestBodySize = MaxRequestBytes;

            if (!request.HasFormContentType)
                return Results.BadRequest(new ErrorDto("invalid_upload", "Expected a multipart form upload."));

            IFormCollection form;
            try
            {
                form = await request.ReadFormAsync(cancellationToken).ConfigureAwait(false);
            }
            catch (BadHttpRequestException ex) when (ex.StatusCode == StatusCodes.Status413PayloadTooLarge)
            {
                return Results.Json(
                    new ErrorDto("file_too_large", "The image exceeds the 20 MB limit."),
                    statusCode: StatusCodes.Status413PayloadTooLarge);
            }
            catch (Exception ex) when (ex is IOException or InvalidDataException)
            {
                // Only the 413 above means too big. A cut-off body or a read timeout is something else.
                return Results.Json(
                    new ErrorDto("invalid_upload", "The upload did not arrive in full. Try again."),
                    statusCode: ex is BadHttpRequestException bad ? bad.StatusCode : StatusCodes.Status400BadRequest);
            }

            var file = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
            if (file is null || file.Length == 0)
                return Results.BadRequest(new ErrorDto("empty_upload", "No file was uploaded."));
            if (file.Length > FlashcardAssetStore.MaxFileBytes)
            {
                return Results.Json(
                    new ErrorDto("file_too_large", "The image exceeds the 20 MB limit."),
                    statusCode: StatusCodes.Status413PayloadTooLarge);
            }

            var extension = Path.GetExtension(file.FileName);
            if (!FlashcardAssetStore.IsImageExtension(extension))
                return Results.BadRequest(new ErrorDto("unsupported_image", "Only PNG, JPEG, GIF, WebP and SVG images can be attached."));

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

            // The display name is the file's own name as on the desktop. Same-named files read alike.
            var displayName = Path.GetFileName(file.FileName);
            if (string.IsNullOrWhiteSpace(displayName))
                displayName = assetId;

            return Results.Ok(new CardAssetDto(assetId, displayName, file.Length));
        });

        // Only a content name in the shared store is cached for good. Other shapes can change.
        endpoints.MapGet("/api/flashcards/assets/{assetId}", (string assetId, HttpResponse response, SharedImageStore images, [FromServices] ISyncPendingAssets? pending = null) =>
        {
            if (images.Locate(assetId) is { } shared)
                return SharedImageStore.IsContentName(assetId)
                    ? ImageFileResults.Immutable(response, shared)
                    : ImageFileResults.Revalidated(response, shared);

            var path = FlashcardAssetStore.ResolvePath(assetId);
            return path is not null && File.Exists(path)
                ? ImageFileResults.Revalidated(response, path)
                : PendingImageResults.Placeholder(response, assetId, pending) ?? Results.NotFound();
        }).AllowImageCookie();
    }
}
