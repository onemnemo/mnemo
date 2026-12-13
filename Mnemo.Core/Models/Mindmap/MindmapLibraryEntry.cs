using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models.Mindmap;

/// <summary>Keeps this metadata off MindmapDocument.</summary>
public sealed record MindmapLibraryEntry
{
    public required MindmapDocument Document { get; init; }

    public string? FolderId { get; init; }

    /// <summary>Their due counts show as a library badge.</summary>
    public IReadOnlyList<string> LinkedDeckIds { get; init; } = Array.Empty<string>();

    public string Sid { get; init; } = string.Empty;

    public bool IsFavorite { get; init; }
}
