using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Hosting;

namespace Mnemo.Host.Events;

public static class EventStreamEndpoint
{
    private static readonly TimeSpan HeartbeatInterval = TimeSpan.FromSeconds(15);

    public static IEndpointConventionBuilder MapEventStream(this IEndpointRouteBuilder endpoints)
        => endpoints.MapGet("/api/events", HandleAsync);

    private static async Task HandleAsync(
        HttpContext context,
        IAppEventSource source,
        IHostApplicationLifetime lifetime,
        CancellationToken cancellationToken)
    {
        var response = context.Response;
        response.Headers.CacheControl = "no-cache";
        response.Headers.ContentType = "text/event-stream";
        // Ask any intermediary (the Vite proxy in dev) not to buffer the stream.
        response.Headers["X-Accel-Buffering"] = "no";
        context.Features.Get<IHttpResponseBodyFeature>()?.DisableBuffering();

        await using var subscription = source.Subscribe();
        var reader = subscription.Reader;

        // WebKitGTK connections can outlive the window. Shutdown must not wait for them.
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(
            cancellationToken, lifetime.ApplicationStopping);
        var streamToken = linked.Token;

        using var heartbeat = new PeriodicTimer(HeartbeatInterval);
        // PeriodicTimer allows only one pending tick. Each wait stays outstanding across loop turns.
        Task<bool>? readWait = null;
        Task<bool>? beatWait = null;

        try
        {
            await ServerSentEvents.WriteEventAsync(
                response, new AppEvent("hello", new { serverTime = DateTimeOffset.UtcNow }), streamToken).ConfigureAwait(false);

            while (!streamToken.IsCancellationRequested)
            {
                readWait ??= reader.WaitToReadAsync(streamToken).AsTask();
                beatWait ??= heartbeat.WaitForNextTickAsync(streamToken).AsTask();

                if (await Task.WhenAny(readWait, beatWait).ConfigureAwait(false) == readWait)
                {
                    if (!await readWait.ConfigureAwait(false))
                        break;
                    readWait = null;
                    while (reader.TryRead(out var evt))
                        await ServerSentEvents.WriteEventAsync(response, evt, streamToken).ConfigureAwait(false);
                }
                else
                {
                    if (!await beatWait.ConfigureAwait(false))
                        break;
                    beatWait = null;
                    await ServerSentEvents.WriteCommentAsync(response, "ping", streamToken).ConfigureAwait(false);
                }
            }
        }
        catch (OperationCanceledException)
        {
            // Client disconnect and host shutdown are normal stream termination.
        }
    }
}
