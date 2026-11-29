using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Overview;

public static class OverviewEndpoints
{
    public static void MapOverview(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/overview/layout", async (IOverviewLayoutStore store, CancellationToken cancellationToken) =>
            (await OverviewLayoutHandler.LoadAsync(store, cancellationToken).ConfigureAwait(false)).ToHttpResult());

        endpoints.MapPut("/api/overview/layout", async (OverviewLayoutDto body, IOverviewLayoutStore store, CancellationToken cancellationToken) =>
            (await OverviewLayoutHandler.SaveAsync(store, body, cancellationToken).ConfigureAwait(false)).ToHttpResult());
    }

    // Results.Ok sends no body for null, which the SPA reads as a failed request.
    private static readonly IResult NeverSaved = Results.Content("null", "application/json");

    public static IResult ToHttpResult(this OverviewLayoutLoadResult loaded) => loaded.Status switch
    {
        OverviewLayoutLoadStatus.Loaded => Results.Ok(loaded.Layout),
        OverviewLayoutLoadStatus.NeverSaved => NeverSaved,
        // Never the null answer since a client would seed a default board and overwrite the stored one.
        _ => Results.Json(
            new ErrorDto("overview_layout_unreadable", loaded.ErrorMessage ?? "The overview layout could not be read."),
            statusCode: StatusCodes.Status500InternalServerError)
    };

    public static IResult ToHttpResult(this OverviewLayoutSaveResult saved) => saved.Status switch
    {
        // Nothing to return since the refetch this triggers brings the normalized board.
        OverviewLayoutSaveStatus.Saved => Results.NoContent(),
        OverviewLayoutSaveStatus.Malformed => Results.BadRequest(
            new ErrorDto("invalid_layout", saved.ErrorMessage ?? "The layout body is not storable.")),
        _ => Results.Json(
            new ErrorDto("overview_layout_unwritable", saved.ErrorMessage ?? "The overview layout could not be saved."),
            statusCode: StatusCodes.Status500InternalServerError)
    };
}
