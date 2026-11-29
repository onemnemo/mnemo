using System.Collections.Generic;
using Mnemo.Core.Models.Mindmap;

namespace Mnemo.Infrastructure.Services.Mindmap;

internal static class MindmapGraph
{
    public static bool WouldCreateCycle(IEnumerable<MindmapEdge> edges, string fromId, string toId)
    {
        if (fromId == toId)
            return true;

        var adjacency = BuildHierarchyAdjacency(edges);
        var queue = new Queue<string>();
        var visited = new HashSet<string> { toId };
        queue.Enqueue(toId);

        while (queue.Count > 0)
        {
            var current = queue.Dequeue();
            if (current == fromId)
                return true;

            if (!adjacency.TryGetValue(current, out var children))
                continue;

            foreach (var child in children)
            {
                if (visited.Add(child))
                    queue.Enqueue(child);
            }
        }

        return false;
    }

    /// <summary>Null if the node is a root.</summary>
    public static MindmapEdge? HierarchyParentEdge(IEnumerable<MindmapEdge> edges, string nodeId)
    {
        foreach (var edge in edges)
        {
            if (edge.Kind == EdgeKind.Hierarchy && edge.ToId == nodeId)
                return edge;
        }

        return null;
    }

    /// <summary>Includes the root itself.</summary>
    public static HashSet<string> CollectSubtree(IEnumerable<MindmapEdge> edges, string rootId) =>
        CollectSubtrees(edges, new[] { rootId });

    /// <summary>Roots are included. The edge list is read once for all roots.</summary>
    public static HashSet<string> CollectSubtrees(IEnumerable<MindmapEdge> edges, IEnumerable<string> rootIds)
    {
        var adjacency = BuildHierarchyAdjacency(edges);
        var result = new HashSet<string>();
        var stack = new Stack<string>();

        foreach (var rootId in rootIds)
        {
            stack.Push(rootId);
            while (stack.Count > 0)
            {
                var current = stack.Pop();
                if (!result.Add(current))
                    continue;

                if (!adjacency.TryGetValue(current, out var children))
                    continue;

                foreach (var child in children)
                    stack.Push(child);
            }
        }

        return result;
    }

    private static Dictionary<string, List<string>> BuildHierarchyAdjacency(IEnumerable<MindmapEdge> edges)
    {
        var adjacency = new Dictionary<string, List<string>>();
        foreach (var edge in edges)
        {
            if (edge.Kind != EdgeKind.Hierarchy)
                continue;

            if (!adjacency.TryGetValue(edge.FromId, out var children))
            {
                children = new List<string>();
                adjacency[edge.FromId] = children;
            }

            children.Add(edge.ToId);
        }

        return adjacency;
    }
}
