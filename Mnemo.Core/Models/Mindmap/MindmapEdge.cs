namespace Mnemo.Core.Models.Mindmap;

/// <summary>Closed set. New kinds are a schema change.</summary>
public enum EdgeKind
{
    /// <summary>Forms a forest with at most one parent per node. Connects nodes only.</summary>
    Hierarchy,

    Link,
}

public sealed record MindmapEdge
{
    public required string Id { get; init; }

    public required string FromId { get; init; }

    public required string ToId { get; init; }

    public EdgeKind Kind { get; init; }

    public string? Label { get; init; }

    public EdgeStyle? Style { get; init; }
}
