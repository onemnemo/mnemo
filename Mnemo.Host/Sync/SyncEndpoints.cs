using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Sync;

/// <summary>
/// The settings page's view of sync. Every route answers with the whole <see cref="SyncStatusDto"/>,
/// so a page that just opened and one that has listened all along hold the same object. Refusals
/// carry a stable code in the shared error shape.
/// </summary>
public static class SyncEndpoints
{
    public sealed record EnableRequest(string? Mode, string? Passphrase)
    {
        // The generated text would print the passphrase.
        public override string ToString() => $"{nameof(EnableRequest)} {{ Mode = {Mode} }}";
    }

    public sealed record ResolveRequest(string? Action, string? Passphrase, bool? Confirm)
    {
        public override string ToString() => $"{nameof(ResolveRequest)} {{ Action = {Action}, Confirm = {Confirm} }}";
    }

    public sealed record PausedRequest(bool Paused);

    public sealed record OffRequest(bool SignOut);

    public sealed record NudgeRequest(string? Reason, string? Window = null);

    public static void MapSync(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/sync/state", (SyncCoordinator sync) => sync.GetStatus());

        // Answers before the browser comes back; the result arrives as a pushed status.
        endpoints.MapPost("/api/sync/google/connect", (SyncCoordinator sync) =>
            Refusable(() => Results.Accepted(value: sync.Connect())));

        endpoints.MapPost("/api/sync/google/cancel", (SyncCoordinator sync) => sync.CancelSignIn());

        endpoints.MapPost("/api/sync/google/disconnect", (SyncCoordinator sync) =>
            RefusableAsync(async () => Results.Ok(await sync.DisconnectAsync().ConfigureAwait(false))));

        endpoints.MapPost("/api/sync/probe", (SyncCoordinator sync) =>
            RefusableAsync(async () => Results.Ok(await sync.ProbeAsync().ConfigureAwait(false))));

        endpoints.MapPost("/api/sync/enable", (EnableRequest? body, SyncCoordinator sync) =>
            RefusableAsync(async () => Results.Ok(await sync.EnableAsync(body?.Mode, body?.Passphrase).ConfigureAwait(false))));

        endpoints.MapPost("/api/sync/resolve", (ResolveRequest? body, SyncCoordinator sync) =>
            RefusableAsync(async () => Results.Ok(await sync.ResolveAsync(body?.Action, body?.Passphrase, body?.Confirm == true).ConfigureAwait(false))));

        endpoints.MapPost("/api/sync/now", (SyncCoordinator sync) =>
            Refusable(() => Results.Accepted(value: sync.SyncNow())));

        endpoints.MapPost("/api/sync/paused", (PausedRequest? body, SyncCoordinator sync) =>
            RefusableAsync(async () => Results.Ok(await sync.SetPausedAsync(body?.Paused ?? false).ConfigureAwait(false))));

        endpoints.MapPost("/api/sync/off", (OffRequest? body, SyncCoordinator sync) =>
            RefusableAsync(async () => Results.Ok(await sync.TurnOffAsync(body?.SignOut ?? false).ConfigureAwait(false))));

        endpoints.MapPost("/api/sync/nudge", (NudgeRequest? body, SyncCoordinator sync) =>
        {
            sync.Nudge(body?.Reason, body?.Window);
            return Results.NoContent();
        });
    }

    private static IResult Refusable(Func<IResult> handler)
    {
        try
        {
            return handler();
        }
        catch (SyncRefusedException refused)
        {
            return Refusal(refused);
        }
    }

    private static async Task<IResult> RefusableAsync(Func<Task<IResult>> handler)
    {
        try
        {
            return await handler().ConfigureAwait(false);
        }
        catch (SyncRefusedException refused)
        {
            return Refusal(refused);
        }
    }

    private static IResult Refusal(SyncRefusedException refused) =>
        Results.Json(new ErrorDto(refused.Code, refused.Message), statusCode: refused.StatusCode);
}
