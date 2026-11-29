using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Mnemo.Host.Contracts;
using Mnemo.Infrastructure.Services.Mindmap;

namespace Mnemo.Host.Mindmap;

// The default options cannot read back IElementContent so the storage serializer is used.
public static class MindmapJson
{
    public static JsonSerializerOptions Options => MindmapDocumentSerializer.Options;

    public static IResult Ok<T>(T value) =>
        Results.Content(JsonSerializer.Serialize(value, Options), "application/json");

    public static IResult Json<T>(T value, int statusCode) =>
        Results.Content(JsonSerializer.Serialize(value, Options), "application/json", statusCode: statusCode);

    // Takes the stream rather than the request so handlers stay callable from a test without an HttpContext.
    public static async Task<(bool Ok, T? Value, IResult? Error)> ReadAsync<T>(
        Stream body,
        CancellationToken cancellationToken) where T : class
    {
        try
        {
            var value = await JsonSerializer
                .DeserializeAsync<T>(body, Options, cancellationToken)
                .ConfigureAwait(false);

            return value is null
                ? (false, null, Results.BadRequest(new ErrorDto("invalid_body", "A request body is required.")))
                : (true, value, null);
        }
        catch (JsonException)
        {
            return (false, null, Results.BadRequest(new ErrorDto("invalid_body", "The request body is not valid JSON.")));
        }
    }
}
