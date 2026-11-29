using System.Text.Json;

namespace Mnemo.Core.Models.Mindmap;

/// <summary>Keeps the original discriminator and raw JSON so the element round trips losslessly.</summary>
public sealed record PlaceholderContent : IElementContent
{
    public required string OriginalType { get; init; }

    public required JsonElement Raw { get; init; }

    public string TypeDiscriminator => OriginalType;
}
