using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Trash;

public static class TrashReady
{
    public static RouteHandlerBuilder RequireTrash(this RouteHandlerBuilder builder) =>
        builder.RequireTrashReconciled().ReportTrashFailures();

    // Reads are gated too because interrupted rows could offer a restore for content already back in place.
    // Returns 503 rather than 500 because the app is still starting.
    public static RouteHandlerBuilder RequireTrashReconciled(this RouteHandlerBuilder builder) =>
        builder.AddEndpointFilter(async (context, next) =>
        {
            var maintenance = context.HttpContext.RequestServices.GetRequiredService<TrashMaintenance>();
            if (maintenance.IsReady)
                return await next(context).ConfigureAwait(false);

            return Results.Json(
                new ErrorDto("trash_reconciling", "The trash is unavailable until it finishes starting."),
                statusCode: StatusCodes.Status503ServiceUnavailable);
        });

    public static RouteHandlerBuilder ReportTrashFailures(this RouteHandlerBuilder builder) =>
        builder.AddEndpointFilter(async (context, next) =>
        {
            try
            {
                return await next(context).ConfigureAwait(false);
            }
            catch (UnknownTrashKindException ex)
            {
                return Results.BadRequest(new ErrorDto(
                    "unknown_trash_kind",
                    $"No module in this build owns trash kind '{ex.Kind}'."));
            }
            catch (TrashSourceUnavailableException ex)
            {
                // The ledger is consistent and a background pass resolves the entry so the client retries.
                return Results.Json(
                    new ErrorDto(
                        "trash_source_unavailable",
                        $"The module that owns '{ex.Kind}' could not complete the request."),
                    statusCode: StatusCodes.Status503ServiceUnavailable);
            }
        });
}
