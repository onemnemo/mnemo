using System.Collections.Generic;

namespace Mnemo.Core.Models.Mindmap;

/// <summary>Closed set. New kinds are a schema change.</summary>
public enum ElementKind
{
    Node,

    /// <summary>Never in the tree and never auto-laid.</summary>
    Shape,

    Text,

    Image,

    Frame,
}

public sealed record MindmapElement
{
    /// <summary>Document-local short id of four base-36 characters.</summary>
    public required string Id { get; init; }

    public ElementKind Kind { get; init; }

    public required IElementContent Content { get; init; }

    public double X { get; init; }

    public double Y { get; init; }

    /// <summary>Null means auto-size to content.</summary>
    public double? Width { get; init; }

    /// <summary>Null means auto-size to content.</summary>
    public double? Height { get; init; }

    /// <summary>Free kinds are implicitly pinned.</summary>
    public bool Pinned { get; init; }

    public bool Collapsed { get; init; }

    /// <summary>Null means fully inherited from the style cascade.</summary>
    public ElementStyle? Style { get; init; }

    /// <summary>Core code never reads it. A field the core needs becomes a schema property.</summary>
    public IReadOnlyDictionary<string, string>? Meta { get; init; }

    /// <summary>
    /// Set by sync on an element whose text two devices changed at once. The value is the text the
    /// other device wrote, which lost to the newer edit. The map shows it until someone picks one.
    /// </summary>
    public const string SyncConflictMetaKey = "sync.conflict";
}
