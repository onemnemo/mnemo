using System;
using System.Collections.Generic;
using System.Linq;

namespace Mnemo.Core.Models.Mindmap;

/// <summary>A delta cannot express this order. Callers sort their arrays to these id lists after applying one. Otherwise inserted siblings go last.</summary>
public sealed record MindmapDocumentOrder
{
    public IReadOnlyList<string> Elements { get; init; } = Array.Empty<string>();

    public IReadOnlyList<string> Edges { get; init; } = Array.Empty<string>();

    public static MindmapDocumentOrder Of(MindmapDocument document)
    {
        ArgumentNullException.ThrowIfNull(document);

        return new MindmapDocumentOrder
        {
            Elements = document.Elements.Select(e => e.Id).ToList(),
            Edges = document.Edges.Select(e => e.Id).ToList(),
        };
    }
}
