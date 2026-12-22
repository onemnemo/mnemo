using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Notes;

public static class NotesReady
{
    // Reads are closed too since a reader cannot tell which blocks have sids in a half-migrated corpus.
    public static TBuilder RequireNotesMigrated<TBuilder>(this TBuilder builder) where TBuilder : IEndpointConventionBuilder =>
        builder.AddEndpointFilter(async (context, next) =>
        {
            var migrator = context.HttpContext.RequestServices.GetRequiredService<INoteSidMigrator>();
            if (migrator.IsComplete)
                return await next(context).ConfigureAwait(false);

            return Results.Json(
                new ErrorDto("notes_migrating", "Notes are unavailable until the note migration completes."),
                statusCode: StatusCodes.Status503ServiceUnavailable);
        });
}
