using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Trash;
using Mnemo.Host.Library;
using Mnemo.Infrastructure.Services.Library;
using static Mnemo.Host.Contracts.Input;

namespace Mnemo.Host.Mindmap;

// Moving a map between folders does not bump the revision or reach undo.
public static class MindmapLibraryEndpoints
{
    public static void MapMindmapLibrary(this IEndpointRouteBuilder endpoints)
    {
        // Whole documents are returned because the gallery thumbnails need the graph.
        endpoints.MapGet("/api/mindmaps/library", async (IMindmapService maps, CancellationToken cancellationToken) =>
        {
            var library = await maps.GetLibraryAsync(cancellationToken).ConfigureAwait(false);
            return library.IsSuccess && library.Value is not null
                ? MindmapJson.Ok(library.Value)
                : Error(library.ErrorMessage, "The mindmap library could not be read.");
        }).RequireLibraryReady();

        endpoints.MapPut("/api/mindmaps/{id}/folder", async (
            string id,
            HttpRequest request,
            IMindmapService maps,
            CancellationToken cancellationToken) =>
        {
            var (ok, body, error) = await MindmapJson.ReadAsync<MoveMindmapDto>(request.Body, cancellationToken).ConfigureAwait(false);
            if (!ok)
                return error!;

            var moved = await maps.MoveToFolderAsync(id, Blank(body!.FolderId), cancellationToken).ConfigureAwait(false);
            return moved.IsSuccess
                ? Results.NoContent()
                : Error(moved.ErrorMessage, $"Mindmap '{id}' could not be filed.");
        }).RequireLibraryReady();

        endpoints.MapPut("/api/mindmaps/{id}/favorite", async (
            string id,
            HttpRequest request,
            IMindmapService maps,
            CancellationToken cancellationToken) =>
        {
            var (ok, body, error) = await MindmapJson.ReadAsync<FavoriteMindmapDto>(request.Body, cancellationToken).ConfigureAwait(false);
            if (!ok)
                return error!;

            var set = await maps.SetFavoriteAsync(id, body!.IsFavorite, cancellationToken).ConfigureAwait(false);
            return set.IsSuccess
                ? Results.NoContent()
                : Error(set.ErrorMessage, $"Mindmap '{id}' could not be changed.");
        }).RequireLibraryReady();
    }

    private static IResult Error(string? detail, string fallback) =>
        Results.Json(new ErrorDto("mindmap_error", detail ?? fallback), statusCode: StatusCodes.Status500InternalServerError);

}
