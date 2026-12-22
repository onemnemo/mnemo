using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Library;

public static class LibraryReady
{
    /// <summary>Returns 503 because the client can act on it.</summary>
    public static TBuilder RequireLibraryReady<TBuilder>(this TBuilder builder) where TBuilder : IEndpointConventionBuilder =>
        builder.AddEndpointFilter(async (context, next) =>
        {
            var migrator = context.HttpContext.RequestServices.GetService<ILibraryMigrator>();
            if (migrator is null or { IsReady: true })
                return await next(context).ConfigureAwait(false);

            var failed = migrator.FailureMessage is { Length: > 0 };
            var message = "Folders are unavailable until the folder migration completes.";
            if (failed)
                message = $"{message} {migrator.FailureMessage}";

            // A failed run needs its own code to show the failure and snapshot path.
            return Results.Json(
                new LibraryMigratingDto(failed ? "library_migration_failed" : "library_migrating", message, migrator.FailureMessage, migrator.SnapshotPath),
                statusCode: StatusCodes.Status503ServiceUnavailable);
        });
}
