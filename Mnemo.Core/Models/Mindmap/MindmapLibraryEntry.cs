using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models.Mindmap;

/// <summary>
/// A map as seen by the library/overview page: the full document (for counts and previews) plus its
/// library organization metadata (folder membership and linked decks). Keeps organization concerns off
/// the pure <see cref="MindmapDocument"/> model while giving the overview everything it renders in one read.
/// </summary>
public sealed record MindmapLibraryEntry
{
    public required MindmapDocument Document { get; init; }

    /// <summary>Owning folder id, or null when the map lives at the library root.</summary>
    public string? FolderId { get; init; }

    /// <summary>Flashcard deck ids linked to this map; their due counts surface as a library badge.</summary>
    public IReadOnlyList<string> LinkedDeckIds { get; init; } = Array.Empty<string>();

    /// <summary>The corpus-unique short id external callers, such as links and exports, address this map by.</summary>
    public string Sid { get; init; } = string.Empty;
}
