using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Services.Sync;
using Mnemo.Host.Assets;
using Mnemo.Host.Contracts;
using Mnemo.Host.Web;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services;

namespace Mnemo.Host.Notes;

// An upload is separate from saving so the block renders before the first autosave.
// An orphaned upload is swept once no session could redo it.
public static class NoteAssetEndpoints
{
    public static void MapNoteAssets(this IEndpointRouteBuilder endpoints)
    {
        // No antiforgery filter is attached since the loopback binding and bearer token are the security boundary.
        endpoints.MapPost("/api/notes/assets", async (HttpRequest request, SharedImageStore images, CancellationToken cancellationToken) =>
        {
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
                return Results.BadRequest(new ErrorDto("unsupported_image", "Only PNG, JPEG, GIF, WebP and BMP images can be inserted."));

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

            var displayName = Path.GetFileName(file.FileName);
            if (string.IsNullOrWhiteSpace(displayName))
                displayName = assetId;

            return Results.Ok(new NoteAssetDto(assetId, displayName, file.Length));
        }).RequireNotesMigrated();

        // Only files in the images or note-assets folders are served so this is not an arbitrary-file endpoint.
        endpoints.MapGet("/api/notes/assets/legacy", (string? path, HttpResponse response) =>
        {
            if (string.IsNullOrWhiteSpace(path))
                return Results.NotFound();

            var resolved = MnemoAppPaths.ResolveStoredImagePath(path);
            if (resolved is null || !ManagedAssetStore.ImageExtensions.Contains(Path.GetExtension(resolved)))
                return Results.NotFound();

            return ImageFileResults.Revalidated(response, resolved);
        }).RequireNotesMigrated().AllowImageCookie();

        // Only a content name is cached for good. Other shapes can change.
        endpoints.MapGet("/api/notes/assets/{assetId}", (string assetId, HttpResponse response, NoteAssets assets, SharedImageStore images, [FromServices] ISyncPendingAssets? pending = null) =>
        {
            if (images.Locate(assetId) is { } shared)
                return SharedImageStore.IsContentName(assetId)
                    ? ImageFileResults.Immutable(response, shared)
                    : ImageFileResults.Revalidated(response, shared);

            var exact = assets.Store.ResolvePath(assetId);
            if (exact is not null)
                return File.Exists(exact)
                    ? ImageFileResults.Revalidated(response, exact)
                    : PendingImageResults.Placeholder(response, assetId, pending) ?? Results.NotFound();

            var byGuid = assets.Store.FindByBareId(assetId)
                ?? ManagedAssetStore.FindByBareId(MnemoAppPaths.GetImagesDirectory(), assetId, assets.Store);
            return byGuid is not null
                ? ImageFileResults.Revalidated(response, byGuid)
                : PendingImageResults.Placeholder(response, assetId, pending) ?? Results.NotFound();
        }).RequireNotesMigrated().AllowImageCookie();

        endpoints.MapPost("/api/notes/asset-sessions", (NoteAssets assets) =>
            Results.Ok(new NoteAssetSessionDto(assets.Sessions.Open()))).RequireNotesMigrated();

        // Closing ends the undo history so the sweep can safely clean up.
        endpoints.MapDelete("/api/notes/asset-sessions/{sessionId}", (string sessionId, NoteAssets assets) =>
        {
            if (!assets.Sessions.Close(sessionId))
                return Results.NotFound();

            assets.Sweeper.SweepInBackground();
            return Results.NoContent();
        }).RequireNotesMigrated();
    }
}
