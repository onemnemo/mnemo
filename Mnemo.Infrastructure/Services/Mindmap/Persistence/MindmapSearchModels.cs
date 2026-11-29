using System;
using System.Collections.Generic;

namespace Mnemo.Infrastructure.Services.Mindmap.Persistence;

public sealed record MindmapSearchEntry(string ElementId, string Text);

public sealed record MindmapSearchHit(string ElementId, string Text);

public sealed record MindmapSearchMatch(string MapId, string ElementId, string Text);

/// <summary>A full write sets FullReplace and lists every element. An edit batch lists only the touched and removed elements.</summary>
public sealed record MindmapSearchDelta
{
    public IReadOnlyList<MindmapSearchEntry> Upserts { get; init; } = Array.Empty<MindmapSearchEntry>();

    public IReadOnlyList<string> Removed { get; init; } = Array.Empty<string>();

    public bool FullReplace { get; init; }
}
