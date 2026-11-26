using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Library;

public static class LibraryReady
{
    /// <summary>
    /// Closes a folder route until the folder migration has finished. 503 rather than 500 because it is a
    /// real state the client can act on: the app is starting, or the migration failed and will be
    /// retried on the next launch.
    /// </summary>
    public static RouteHandlerBuilder RequireLibraryReady(this RouteHandlerBuilder builder) =>
        builder.AddEndpointFilter(async (context, next) =>
        {
            var migrator = context.HttpContext.RequestServices.GetService<ILibraryMigrator>();
            if (migrator is null or { IsReady: true })
                return await next(context).ConfigureAwait(false);

            var failed = migrator.FailureMessage is { Length: > 0 };
            var message = "Folders are unavailable until the folder migration completes.";
            if (failed)
                message = $"{message} {migrator.FailureMessage}";

            // A failed run has its own code: the client words a run in progress itself, and the failure
            // and the snapshot path have to reach the person rather than a "try again".
            return Results.Json(
                new LibraryMigratingDto(failed ? "library_migration_failed" : "library_migrating", message, migrator.FailureMessage, migrator.SnapshotPath),
                statusCode: StatusCodes.Status503ServiceUnavailable);
        });
}

/// <summary>The 503 body while folders are closed. Carries why and where the pre-migration copy is when a run failed.</summary>
public sealed record LibraryMigratingDto(string Error, string Message, string? Failure, string? SnapshotPath);
