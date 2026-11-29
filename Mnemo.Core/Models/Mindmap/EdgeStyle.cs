namespace Mnemo.Core.Models.Mindmap;

/// <summary>Line rendering style for an edge. Independent of the arrow caps.</summary>
public enum LineStyle
{
    Solid,
    Dashed,
    Dotted,
    Double,
}

public enum EdgeRouting
{
    Curve,
    Straight,
    Orthogonal,
}

public enum ArrowCap
{
    None,
    Arrow,
    Dot,
}

public enum EdgeWidthProfile
{
    Uniform,

    Taper,
}

/// <summary>Null members inherit from the style cascade.</summary>
public sealed record EdgeStyle
{
    public LineStyle? Line { get; init; }

    public EdgeWidthProfile? WidthProfile { get; init; }

    public EdgeRouting? Routing { get; init; }

    public ArrowCap? StartCap { get; init; }

    public ArrowCap? EndCap { get; init; }

    /// <summary>A theme token such as stroke or palette.3, or a literal #RRGGBB hex.</summary>
    public string? Color { get; init; }

    public double? Thickness { get; init; }
}
