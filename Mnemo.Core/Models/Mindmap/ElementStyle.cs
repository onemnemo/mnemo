namespace Mnemo.Core.Models.Mindmap;

/// <summary>Font size step. Maps to typography tokens. Sizes are never free points.</summary>
public enum FontScale
{
    S,
    M,
    L,
    XL,
}

/// <summary>The visual shape of a node card.</summary>
public enum NodeShape
{
    Card,
    Pill,
    Plain,
    Outline,
}

/// <summary>The order runs from element first to theme last. Color members are theme tokens or literal #RRGGBB hex.</summary>
public sealed record ElementStyle
{
    public string? Fill { get; init; }

    public string? Stroke { get; init; }

    public string? TextColor { get; init; }

    public FontScale? FontScale { get; init; }

    public NodeShape? NodeShape { get; init; }

    public string? Icon { get; init; }
}
