using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models.Mindmap;

/// <summary>X and Y hold the current top-left position and the result for the free algorithm.</summary>
public readonly record struct LayoutNode
{
    public required string Id { get; init; }

    public string? ParentId { get; init; }

    public int Order { get; init; }

    public double Width { get; init; }

    public double Height { get; init; }

    /// <summary>Descendants are hidden and excluded from layout. The node itself is still placed.</summary>
    public bool Collapsed { get; init; }

    /// <summary>Keeps its current X and Y instead of being flowed.</summary>
    public bool Pinned { get; init; }

    public double X { get; init; }

    public double Y { get; init; }
}

/// <summary>A computed top-left position for one node.</summary>
public readonly record struct LayoutPosition(double X, double Y);

/// <summary>Holds the revision it was taken at. A stale result can be discarded.</summary>
public sealed record LayoutSnapshot
{
    public required string RootId { get; init; }

    /// <summary>Nodes come in no particular order.</summary>
    public required IReadOnlyList<LayoutNode> Nodes { get; init; }

    /// <summary>Layout algorithm id from the open registry.</summary>
    public string Algorithm { get; init; } = MindmapLayoutAlgorithms.Balanced;

    public LayoutOptions? Options { get; init; }

    public long Revision { get; init; }
}

/// <summary>A caller drops a result the document has already moved past.</summary>
public sealed record LayoutResult
{
    public required IReadOnlyDictionary<string, LayoutPosition> Positions { get; init; }

    public long Revision { get; init; }

    public static LayoutResult Empty { get; } = new()
    {
        Positions = new Dictionary<string, LayoutPosition>(),
    };
}
