using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Updates;

/// <summary>Every route answers with the whole UpdateStatus and download and apply answer 202.</summary>
public static class UpdateEndpoints
{
    /// <summary>A startup check may decline. A check the user asked for never declines.</summary>
    public sealed record CheckRequest(bool Automatic);

    /// <summary>Set on the first launch after an update. Null on every other call, even in the same run.</summary>
    public sealed record LaunchNotice(string? UpdatedToVersion);

    public static void MapUpdates(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/updates/state", async (UpdateCoordinator coordinator, CancellationToken ct) =>
            await coordinator.GetStatusAsync(ct).ConfigureAwait(false));

        // A POST because the call spends a snooze launch and the one-shot update marker.
        endpoints.MapPost("/api/updates/launch", async (UpdateCoordinator coordinator, CancellationToken ct) =>
            new LaunchNotice(await coordinator.BeginLaunchAsync(ct).ConfigureAwait(false)));

        endpoints.MapPost("/api/updates/snooze", async (UpdateCoordinator coordinator, CancellationToken ct) =>
            await coordinator.SnoozeAsync(ct).ConfigureAwait(false));

        // No 409 when nothing is left to skip. The prompt is already off.
        endpoints.MapPost("/api/updates/skip", async (UpdateCoordinator coordinator, CancellationToken ct) =>
            await coordinator.SkipAvailableVersionAsync(ct).ConfigureAwait(false));

        endpoints.MapPost("/api/updates/check", async (CheckRequest? body, UpdateCoordinator coordinator, CancellationToken ct) =>
            await coordinator.CheckAsync(body?.Automatic ?? false, ct).ConfigureAwait(false));

        endpoints.MapPost("/api/updates/download", async (UpdateCoordinator coordinator, CancellationToken ct) =>
        {
            var status = await coordinator.GetStatusAsync(ct).ConfigureAwait(false);

            // The SPA hides the button so this check is only a backstop against a generic error deep in the service.
            if (!status.SupportsInAppApply)
                return Results.Json(
                    new ErrorDto("update_unsupported", "This build cannot install updates in place."),
                    statusCode: StatusCodes.Status409Conflict);

            if (status.AvailableVersion is null)
                return Results.Json(
                    new ErrorDto("nothing_to_download", "No update has been found to download."),
                    statusCode: StatusCodes.Status409Conflict);

            var started = await coordinator.BeginDownloadAsync(ct).ConfigureAwait(false);
            return Results.Accepted(value: started);
        });

        endpoints.MapPost("/api/updates/apply", (UpdateCoordinator coordinator) =>
        {
            if (!coordinator.CanApply)
                return Results.Json(
                    new ErrorDto("not_ready", "No downloaded update is waiting to be applied."),
                    statusCode: StatusCodes.Status409Conflict);

            // Answered before the apply because applying replaces this process. The short delay lets the response leave first.
            _ = Task.Run(async () =>
            {
                await Task.Delay(TimeSpan.FromMilliseconds(500)).ConfigureAwait(false);
                await coordinator.ApplyAsync().ConfigureAwait(false);
            });

            return Results.Accepted();
        });
    }
}
