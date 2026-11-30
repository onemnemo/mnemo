using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models.Mindmap;

public abstract record MindmapEditOp;

public sealed record MindmapNodeSpec
{
    /// <summary>The created id is returned under this ref in the id map.</summary>
    public string? Ref { get; init; }

    /// <summary>Ignored when Content is set.</summary>
    public string? Text { get; init; }

    public IElementContent? Content { get; init; }

    public IReadOnlyList<MindmapNodeSpec> Children { get; init; } = Array.Empty<MindmapNodeSpec>();

    /// <summary>The node is placed at X and Y and pinned when both are set.</summary>
    public double? X { get; init; }

    public double? Y { get; init; }

    /// <summary>False places the node without pinning it. The next arrange can then move it.</summary>
    public bool? Pin { get; init; }

    /// <summary>Null leaves it to the template and theme.</summary>
    public ElementStyle? Style { get; init; }

    /// <summary>Ignored for a node with no parent.</summary>
    public EdgeStyle? EdgeStyle { get; init; }

    public string? EdgeLabel { get; init; }

    /// <summary>Null or false leaves it expanded.</summary>
    public bool? Collapsed { get; init; }
}

/// <summary>No Under means a new floating cluster.</summary>
public sealed record AddNodesOp : MindmapEditOp
{
    public string? Under { get; init; }

    public string? After { get; init; }

    public required IReadOnlyList<MindmapNodeSpec> Nodes { get; init; }

    /// <summary>Ids do not exist until this op runs.</summary>
    public IReadOnlyList<MindmapLinkSpec> Links { get; init; } = Array.Empty<MindmapLinkSpec>();
}

/// <summary>A link line joins two nodes of the same add op. Each is named by its spec ref.</summary>
public sealed record MindmapLinkSpec
{
    public required string A { get; init; }

    public required string B { get; init; }

    public string? Label { get; init; }

    public EdgeStyle? Style { get; init; }
}

/// <summary>Partial update of a single element. Null members are left unchanged.</summary>
public sealed record SetOp : MindmapEditOp
{
    public required string Id { get; init; }

    public string? Text { get; init; }

    /// <summary>Replaces the content wholesale and must match the element's kind.</summary>
    public IElementContent? Content { get; init; }

    /// <summary>Merge these style overrides onto the element's existing style (non-null members win).</summary>
    public ElementStyle? Style { get; init; }

    public bool ClearStyle { get; init; }

    /// <summary>Drop the mark sync left when two devices changed the element's text at once.</summary>
    public bool ClearSyncConflict { get; init; }

    public bool? Collapsed { get; init; }

    public bool? Pinned { get; init; }

    /// <summary>Null leaves it unchanged.</summary>
    public double? Width { get; init; }

    /// <summary>Null leaves it unchanged.</summary>
    public double? Height { get; init; }
}

/// <summary>Repositioning implies pinning unless Pin says otherwise.</summary>
public sealed record MoveOp : MindmapEditOp
{
    public required string Id { get; init; }

    /// <summary>Mutually exclusive with an X/Y reposition.</summary>
    public string? Under { get; init; }

    public string? After { get; init; }

    public double? X { get; init; }

    public double? Y { get; init; }

    /// <summary>False moves the element without pinning it. A later layout pass can move it again.</summary>
    public bool? Pin { get; init; }
}

/// <summary>Deleting a frame orphans its members.</summary>
public sealed record DeleteOp : MindmapEditOp
{
    public required IReadOnlyList<string> Ids { get; init; }
}

public sealed record LinkOp : MindmapEditOp
{
    public string? Ref { get; init; }

    public required string A { get; init; }

    public required string B { get; init; }

    public string? Label { get; init; }

    public EdgeStyle? Style { get; init; }
}

/// <summary>Removing a hierarchy edge detaches the child.</summary>
public sealed record UnlinkOp : MindmapEditOp
{
    public string? EdgeId { get; init; }

    public string? A { get; init; }

    public string? B { get; init; }
}

public sealed record SetEdgeOp : MindmapEditOp
{
    public required string EdgeId { get; init; }

    /// <summary>An empty string clears it. Null leaves the label unchanged.</summary>
    public string? Label { get; init; }

    /// <summary>Merge these style overrides onto the edge's existing style (non-null members win).</summary>
    public EdgeStyle? Style { get; init; }

    public bool ClearStyle { get; init; }
}

public sealed record StyleSubtreeOp : MindmapEditOp
{
    public string? Root { get; init; }

    public IReadOnlyList<string>? Ids { get; init; }

    public required ElementStyle Style { get; init; }
}

public sealed record LayoutOp : MindmapEditOp
{
    public string? Root { get; init; }

    public string? Algorithm { get; init; }

    /// <summary>With a Root an empty string clears that cluster's override. Null leaves it alone.</summary>
    public string? TemplateId { get; init; }

    public LayoutOptions? Options { get; init; }

    /// <summary>Applies only when Root is null.</summary>
    public EdgeStyle? EdgeDefaults { get; init; }

    public CanvasBackground? Background { get; init; }
}

public sealed record AddElementOp : MindmapEditOp
{
    public string? Ref { get; init; }

    public ElementKind Kind { get; init; }

    public double X { get; init; }

    public double Y { get; init; }

    public required IElementContent Content { get; init; }

    public double? Width { get; init; }

    public double? Height { get; init; }
}

public sealed record FrameOp : MindmapEditOp
{
    public required string Id { get; init; }

    public IReadOnlyList<string>? Add { get; init; }

    public IReadOnlyList<string>? Remove { get; init; }
}
