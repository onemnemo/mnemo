using System;
using System.Collections.Generic;
using System.Linq;

namespace Mnemo.Core.Models.Mindmap;

/// <remarks>Names only clusters whose root survives. A deleted root is already pruned.</remarks>
public sealed record MindmapRestoreDelta
{
    public IReadOnlyList<MindmapElement> Elements { get; init; } = Array.Empty<MindmapElement>();

    public IReadOnlyList<MindmapEdge> Edges { get; init; } = Array.Empty<MindmapEdge>();

    public IReadOnlyList<ClusterSettings> Clusters { get; init; } = Array.Empty<ClusterSettings>();

    public IReadOnlyList<string> RemoveElementIds { get; init; } = Array.Empty<string>();

    public IReadOnlyList<string> RemoveEdgeIds { get; init; } = Array.Empty<string>();

    public IReadOnlyList<string> RemoveClusterRootIds { get; init; } = Array.Empty<string>();

    /// <summary>A row with no placement is appended. Each anchor is already in the document or placed earlier in this list.</summary>
    public IReadOnlyList<MindmapRestorePlacement> ElementPlacements { get; init; } = Array.Empty<MindmapRestorePlacement>();

    /// <summary>Edge order is sibling order. This puts a deleted first child back first.</summary>
    public IReadOnlyList<MindmapRestorePlacement> EdgePlacements { get; init; } = Array.Empty<MindmapRestorePlacement>();

    /// <summary>Sent whole. Canvas settings belong to no element, so an undo would otherwise restore nothing.</summary>
    public MindmapCanvasOptions? Canvas { get; init; }

    /// <summary>A rename is an ordinary write because the title belongs to the document.</summary>
    public string? Title { get; init; }

    public bool IsEmpty =>
        Elements.Count == 0 && Edges.Count == 0 && Clusters.Count == 0 &&
        RemoveElementIds.Count == 0 && RemoveEdgeIds.Count == 0 && RemoveClusterRootIds.Count == 0 &&
        Canvas is null && Title is null;

    /// <summary>Unchanged rows are skipped by value equality. A new row is placed after the row before it.</summary>
    public static MindmapRestoreDelta Between(MindmapDocument from, MindmapDocument to)
    {
        ArgumentNullException.ThrowIfNull(from);
        ArgumentNullException.ThrowIfNull(to);

        var (elements, elementPlacements, removeElementIds) = Diff(from.Elements, to.Elements, e => e.Id);
        var (edges, edgePlacements, removeEdgeIds) = Diff(from.Edges, to.Edges, e => e.Id);

        var fromClusters = from.Clusters.ToDictionary(c => c.RootId);
        var toClusters = to.Clusters.ToDictionary(c => c.RootId);
        var clusters = toClusters.Values
            .Where(c => !fromClusters.TryGetValue(c.RootId, out var prev) || !prev.Equals(c))
            .ToList();
        var surviving = to.Elements.Select(e => e.Id).ToHashSet();
        var removeClusterRootIds = fromClusters.Keys
            .Where(rootId => !toClusters.ContainsKey(rootId) && surviving.Contains(rootId))
            .ToList();

        return new MindmapRestoreDelta
        {
            Elements = elements,
            Edges = edges,
            Clusters = clusters,
            RemoveElementIds = removeElementIds,
            RemoveEdgeIds = removeEdgeIds,
            RemoveClusterRootIds = removeClusterRootIds,
            ElementPlacements = elementPlacements,
            EdgePlacements = edgePlacements,
            Canvas = to.Canvas.Equals(from.Canvas) ? null : to.Canvas,
            Title = string.Equals(to.Title, from.Title, StringComparison.Ordinal) ? null : to.Title,
        };
    }

    /// <summary>Each added row's anchor is an untouched row or one listed before it.</summary>
    private static (List<T> Changed, List<MindmapRestorePlacement> Placements, List<string> Removed) Diff<T>(
        IReadOnlyList<T> from, IReadOnlyList<T> to, Func<T, string> id)
        where T : IEquatable<T>
    {
        var fromById = from.ToDictionary(id);
        var toIds = new HashSet<string>(to.Select(id));
        var changed = new List<T>();
        var placements = new List<MindmapRestorePlacement>();

        string? previous = null;
        foreach (var row in to)
        {
            var rowId = id(row);
            if (!fromById.TryGetValue(rowId, out var prev))
            {
                changed.Add(row);
                placements.Add(new MindmapRestorePlacement(rowId, previous));
            }
            else if (!prev.Equals(row))
            {
                changed.Add(row);
            }

            previous = rowId;
        }

        var removed = from.Select(id).Where(rowId => !toIds.Contains(rowId)).ToList();
        return (changed, placements, removed);
    }
}
