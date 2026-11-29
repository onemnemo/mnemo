using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models.Mindmap;

/// <summary>Instances are immutable. Only the command layer builds new ones for each committed edit.</summary>
public sealed record MindmapDocument
{
    /// <summary>v2 readers reject other versions on load.</summary>
    public int SchemaVersion { get; init; } = 2;

    public required string Id { get; init; }

    public string Title { get; init; } = "Untitled";

    /// <summary>Bumped once per committed edit batch. Used for optimistic concurrency.</summary>
    public long Revision { get; init; }

    public IReadOnlyList<MindmapElement> Elements { get; init; } = Array.Empty<MindmapElement>();

    public IReadOnlyList<MindmapEdge> Edges { get; init; } = Array.Empty<MindmapEdge>();

    public IReadOnlyList<ClusterSettings> Clusters { get; init; } = Array.Empty<ClusterSettings>();

    public MindmapCanvasOptions Canvas { get; init; } = new();

    public DateTime CreatedAt { get; init; }

    public DateTime ModifiedAt { get; init; }
}
