using System;

namespace Mnemo.Core.Models.Mindmap;

/// <summary>Read from indexed columns. Listing never parses the full document.</summary>
public sealed record MindmapDocumentSummary
{
    public required string Id { get; init; }

    public required string Title { get; init; }

    public long Revision { get; init; }

    public DateTime ModifiedAt { get; init; }

    public string Sid { get; init; } = string.Empty;

    public string? FolderId { get; init; }

    public bool IsFavorite { get; init; }
}
