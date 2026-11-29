using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models.Mindmap;

/// <summary>Pass Revision on a follow-up edit.</summary>
public sealed record MindmapFindResult
{
    public long Revision { get; init; }

    public IReadOnlyList<MindmapFindHit> Hits { get; init; } = Array.Empty<MindmapFindHit>();
}

public sealed record MindmapFindHit
{
    public required string ElementId { get; init; }

    public required string Text { get; init; }

    /// <summary>Empty for root nodes and free elements. Ancestor texts are joined with " &gt; ".</summary>
    public string Path { get; init; } = string.Empty;
}
