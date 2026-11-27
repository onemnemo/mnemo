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

namespace Mnemo.Host.Mindmap;

/// <summary>
/// The gallery's data: every map with the metadata stored beside it rather than inside it (which folder
/// it sits in, which decks it links to).
/// <para>
/// Folder membership deliberately lives on the library row and not in the document, so moving a map
/// between folders is not an edit to the map and does not bump its revision or land in undo.
/// </para>
/// </summary>
public static class MindmapLibraryEndpoints
{
    public static void MapMindmapLibrary(this IEndpointRouteBuilder endpoints)
    {
        // The whole documents, not headers: the gallery draws a real thumbnail of each map, and a
        // thumbnail needs the graph. Headers alone are served by GET /api/mindmaps for callers that
        // only need to name the maps.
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
    }

    private static IResult Error(string? detail, string fallback) =>
        Results.Json(new ErrorDto("mindmap_error", detail ?? fallback), statusCode: StatusCodes.Status500InternalServerError);

    private static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
