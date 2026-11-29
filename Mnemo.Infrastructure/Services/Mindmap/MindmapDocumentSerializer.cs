using System.Text.Json;
using System.Text.Json.Serialization;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Serialization;

namespace Mnemo.Infrastructure.Services.Mindmap;

/// <summary>
/// Storage JSON uses full descriptive camelCase property names and omits defaults for compactness.
/// The wire format compaction is a separate concern.
/// Unknown element content round-trips via <see cref="ElementContentJsonConverter"/>.
/// </summary>
public static class MindmapDocumentSerializer
{
    /// <summary>Reused everywhere so read and write always agree.</summary>
    public static JsonSerializerOptions Options { get; } = CreateOptions();

    public static string Serialize(MindmapDocument document) =>
        JsonSerializer.Serialize(document, Options);

    public static MindmapDocument? Deserialize(string json) =>
        JsonSerializer.Deserialize<MindmapDocument>(json, Options);

    private static JsonSerializerOptions CreateOptions()
    {
        var options = new JsonSerializerOptions
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingDefault,
            WriteIndented = false,
        };
        options.Converters.Add(new ElementContentJsonConverter());
        options.Converters.Add(new ImageCropJsonConverter());
        options.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase));
        return options;
    }
}
