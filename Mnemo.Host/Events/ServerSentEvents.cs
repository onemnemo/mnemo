using System.Text.Json;
using Microsoft.AspNetCore.Http;

namespace Mnemo.Host.Events;

/// <summary>Payloads are compact JSON with no embedded newlines. Each event is a single data line.</summary>
internal static class ServerSentEvents
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static async Task WriteEventAsync(HttpResponse response, AppEvent evt, CancellationToken cancellationToken)
    {
        var payload = JsonSerializer.Serialize(evt.Data, Json);
        await response.WriteAsync($"event: {evt.Type}\ndata: {payload}\n\n", cancellationToken).ConfigureAwait(false);
        await response.Body.FlushAsync(cancellationToken).ConfigureAwait(false);
    }

    public static async Task WriteCommentAsync(HttpResponse response, string comment, CancellationToken cancellationToken)
    {
        await response.WriteAsync($": {comment}\n\n", cancellationToken).ConfigureAwait(false);
        await response.Body.FlushAsync(cancellationToken).ConfigureAwait(false);
    }
}
