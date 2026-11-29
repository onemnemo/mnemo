using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models.Mindmap;

public enum ShapeType
{
    Rectangle,
    Ellipse,
    Diamond,
    Hexagon,
    Parallelogram,
    Line,
    Arrow,
    Blob,
}

public sealed record ShapeContent : IElementContent
{
    public ShapeType Shape { get; init; } = ShapeType.Rectangle;

    public string? Text { get; init; }

    public IReadOnlyList<InlineSpan>? Runs { get; init; }

    /// <summary>Degrees clockwise about the box centre. Read for closed shapes only.</summary>
    public double Rotation { get; init; }

    /// <summary>Where a line or arrow runs. Null reads as the box's diagonal.</summary>
    public LineGeometry? Line { get; init; }

    /// <summary>Null follows the shape. A line has no cap. An arrow has none at its start.</summary>
    public ArrowCap? StartCap { get; init; }

    /// <summary>Null follows the shape. A line has no cap. An arrow has a head.</summary>
    public ArrowCap? EndCap { get; init; }

    /// <summary>Null is the outline weight every shape draws at.</summary>
    public double? Thickness { get; init; }

    public string TypeDiscriminator => ElementContentDiscriminators.Shape;
}

/// <remarks>Must stay a reference type. The sparse serializer drops default-valued structs.</remarks>
public sealed record CanvasPoint(double X, double Y);

public enum AnchorSide
{
    Top,
    Right,
    Bottom,
    Left,
}

public sealed record LineAttachment
{
    /// <summary>Invalid stored ids are detached during normalization.</summary>
    public string ElementId { get; init; } = string.Empty;

    public AnchorSide Side { get; init; }
}

public sealed record LineGeometry
{
    public CanvasPoint? Start { get; init; }

    public CanvasPoint? End { get; init; }

    /// <summary>Control point of a quadratic curve. Null is a straight line.</summary>
    public CanvasPoint? Bend { get; init; }

    public LineAttachment? StartAt { get; init; }

    public LineAttachment? EndAt { get; init; }
}

public sealed record FreeTextContent : IElementContent
{
    public string Text { get; init; } = string.Empty;

    public IReadOnlyList<InlineSpan>? Runs { get; init; }

    public string TypeDiscriminator => ElementContentDiscriminators.FreeText;
}

/// <summary>An empty AssetId is a placeholder waiting for a picture.</summary>
public sealed record CanvasImageContent : IElementContent
{
    public required string AssetId { get; init; }

    /// <summary>Null shows the whole image.</summary>
    public ImageCrop? Crop { get; init; }

    public string TypeDiscriminator => ElementContentDiscriminators.CanvasImage;
}

/// <summary>Membership is explicit through ChildIds. Frames may not contain frames in v2.</summary>
public sealed record FrameContent : IElementContent
{
    public string Title { get; init; } = string.Empty;

    public IReadOnlyList<string> ChildIds { get; init; } = Array.Empty<string>();

    public string TypeDiscriminator => ElementContentDiscriminators.Frame;
}
