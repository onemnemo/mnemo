using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Services;

namespace Mnemo.Host.Mindmap;

internal static class MindmapArrange
{
    // Matches the desktop gap.
    private const double ClusterGap = 64;

    // Only the client measures text, so these defaults cover unmeasured nodes.
    private const double DefaultWidth = 120;
    private const double DefaultHeight = 32;

    // Pinned nodes and frame members keep their place since a frame is drawn around them.
    public static async Task<IReadOnlyList<MindmapEditOp>> ComputeAsync(
        MindmapDocument document,
        IReadOnlyDictionary<string, MindmapArrangeSize> sizes,
        string? algorithm,
        IMindmapLayoutService layout,
        CancellationToken cancellationToken)
    {
        // Maps from other builds can repeat ids, so duplicates must not throw.
        var nodeById = new Dictionary<string, MindmapElement>(StringComparer.Ordinal);
        foreach (var element in document.Elements)
        {
            if (element.Kind == ElementKind.Node)
                nodeById.TryAdd(element.Id, element);
        }

        if (nodeById.Count == 0)
            return Array.Empty<MindmapEditOp>();

        var framed = FramedIds(document, nodeById);
        var held = HeldBoxes(nodeById, framed, sizes);

        var childrenOf = new Dictionary<string, List<string>>(StringComparer.Ordinal);
        var parentOf = new Dictionary<string, string>(StringComparer.Ordinal);

        // Sibling order is stored only by edge order so edges must be read in document order.
        foreach (var edge in document.Edges)
        {
            if (edge.Kind != EdgeKind.Hierarchy) continue;
            if (!nodeById.ContainsKey(edge.FromId) || !nodeById.ContainsKey(edge.ToId)) continue;

            if (!childrenOf.TryGetValue(edge.FromId, out var kids))
            {
                kids = new List<string>();
                childrenOf[edge.FromId] = kids;
            }
            kids.Add(edge.ToId);
            parentOf[edge.ToId] = edge.FromId;
        }

        var clusterSettings = new Dictionary<string, ClusterSettings>(StringComparer.Ordinal);
        foreach (var cluster in document.Clusters)
            clusterSettings.TryAdd(cluster.RootId, cluster);

        var placed = new Dictionary<string, LayoutPosition>(StringComparer.Ordinal);
        var chosen = new List<MindmapEditOp>();
        var stackTop = 0.0;

        // Claiming each node once keeps the walk finite on a cycle or a second parent.
        var claimed = new HashSet<string>(StringComparer.Ordinal);

        // Document order keeps repeated arranges identical.
        foreach (var root in document.Elements.Where(e => e.Kind == ElementKind.Node && !parentOf.ContainsKey(e.Id)))
        {
            var nodes = Collect(root.Id, nodeById, childrenOf, sizes, framed, claimed);
            if (nodes.Count == 0)
                continue;
            var settings = clusterSettings.GetValueOrDefault(root.Id);

            // The chosen layout is recorded in the same batch so one undo reverts both.
            if (algorithm is not null && !string.Equals(settings?.LayoutAlgorithm, algorithm, StringComparison.Ordinal))
                chosen.Add(new LayoutOp { Root = root.Id, Algorithm = algorithm });

            var snapshot = new LayoutSnapshot
            {
                RootId = root.Id,
                Nodes = nodes,
                Algorithm = algorithm ?? settings?.LayoutAlgorithm ?? MindmapLayoutAlgorithms.Balanced,
                Options = settings?.Options,
                Revision = document.Revision,
            };

            var computed = await layout.ComputeAsync(snapshot, cancellationToken).ConfigureAwait(false);
            if (!computed.IsSuccess || computed.Value is null)
                continue;

            Merge(placed, computed.Value.Positions, nodes, root.Pinned || framed.Contains(root.Id), held, ref stackTop);
        }

        var moves = new List<MindmapEditOp>(chosen);
        foreach (var (id, position) in placed)
        {
            var element = nodeById[id];
            var x = Math.Round(position.X);
            var y = Math.Round(position.Y);
            // Skipped since a no-op move would still reach the undo stack.
            if (x == Math.Round(element.X) && y == Math.Round(element.Y))
                continue;
            // Unpinned because pinning here would pin the whole map on one arrange.
            moves.Add(new MoveOp { Id = id, X = x, Y = y, Pin = false });
        }

        return moves;
    }

    private static HashSet<string> FramedIds(
        MindmapDocument document,
        IReadOnlyDictionary<string, MindmapElement> nodeById)
    {
        var framed = new HashSet<string>(StringComparer.Ordinal);
        foreach (var element in document.Elements)
        {
            if (element.Kind != ElementKind.Frame || element.Content is not FrameContent frame)
                continue;
            foreach (var id in frame.ChildIds)
            {
                if (nodeById.ContainsKey(id))
                    framed.Add(id);
            }
        }

        return framed;
    }

    private static List<HeldBox> HeldBoxes(
        IReadOnlyDictionary<string, MindmapElement> nodeById,
        IReadOnlySet<string> framed,
        IReadOnlyDictionary<string, MindmapArrangeSize> sizes)
    {
        var held = new List<HeldBox>();
        foreach (var (id, element) in nodeById)
        {
            if (!element.Pinned && !framed.Contains(id))
                continue;
            var size = sizes.GetValueOrDefault(id);
            var width = size.Width > 0 ? size.Width : element.Width ?? DefaultWidth;
            var height = size.Height > 0 ? size.Height : element.Height ?? DefaultHeight;
            held.Add(new HeldBox(id, element.X, element.Y, element.X + width, element.Y + height));
        }

        // Ascending so one pass only pushes a cluster further down.
        held.Sort((a, b) => a.MinY.CompareTo(b.MinY));
        return held;
    }

    // Keeps each cluster self-contained on a malformed graph.
    private static List<LayoutNode> Collect(
        string rootId,
        IReadOnlyDictionary<string, MindmapElement> nodeById,
        IReadOnlyDictionary<string, List<string>> childrenOf,
        IReadOnlyDictionary<string, MindmapArrangeSize> sizes,
        IReadOnlySet<string> framed,
        HashSet<string> claimed)
    {
        var nodes = new List<LayoutNode>();
        var stack = new Stack<Reached>();
        stack.Push(new Reached(rootId, null, 0));

        while (stack.Count > 0)
        {
            var (id, parentId, order) = stack.Pop();
            if (!claimed.Add(id))
                continue;

            var element = nodeById[id];
            var size = sizes.GetValueOrDefault(id);

            nodes.Add(new LayoutNode
            {
                Id = id,
                ParentId = parentId,
                Order = order,
                Width = size.Width > 0 ? size.Width : element.Width ?? DefaultWidth,
                Height = size.Height > 0 ? size.Height : element.Height ?? DefaultHeight,
                Collapsed = element.Collapsed,
                Pinned = element.Pinned || framed.Contains(id),
                X = element.X,
                Y = element.Y,
            });

            if (!childrenOf.TryGetValue(id, out var kids)) continue;
            // Push in reverse so popping yields sibling order. Layout providers rely on it.
            for (var i = kids.Count - 1; i >= 0; i--)
                stack.Push(new Reached(kids[i], id, i));
        }

        return nodes;
    }

    // Clusters are laid out about their own origin so each is placed below the last.
    private static void Merge(
        Dictionary<string, LayoutPosition> placed,
        IReadOnlyDictionary<string, LayoutPosition> cluster,
        IReadOnlyList<LayoutNode> nodes,
        bool rootPinned,
        IReadOnlyList<HeldBox> held,
        ref double stackTop)
    {
        if (rootPinned || cluster.Count == 0)
        {
            foreach (var (id, position) in cluster)
                placed[id] = position;
            return;
        }

        var byId = nodes.ToDictionary(n => n.Id, StringComparer.Ordinal);
        var minX = double.MaxValue;
        var maxX = double.MinValue;
        var minY = double.MaxValue;
        var maxY = double.MinValue;
        foreach (var (id, position) in cluster)
        {
            var width = DefaultWidth;
            var height = DefaultHeight;
            if (byId.TryGetValue(id, out var node))
            {
                if (node.Pinned)
                    continue;
                width = node.Width;
                height = node.Height;
            }

            minX = Math.Min(minX, position.X);
            maxX = Math.Max(maxX, position.X + width);
            minY = Math.Min(minY, position.Y);
            maxY = Math.Max(maxY, position.Y + height);
        }

        if (minY == double.MaxValue)
        {
            foreach (var (id, position) in cluster)
                placed[id] = position;
            return;
        }

        var dy = Clear(held, byId, minX, maxX, minY, maxY, stackTop - minY);
        foreach (var (id, position) in cluster)
            placed[id] = byId.TryGetValue(id, out var node) && node.Pinned
                ? position
                : new LayoutPosition(position.X, position.Y + dy);
        stackTop = maxY + dy + ClusterGap;
    }

    // A cluster's own pinned nodes are not obstacles since dropping below them would only stretch it more.
    private static double Clear(
        IReadOnlyList<HeldBox> held,
        IReadOnlyDictionary<string, LayoutNode> byId,
        double minX,
        double maxX,
        double minY,
        double maxY,
        double dy)
    {
        foreach (var box in held)
        {
            if (byId.ContainsKey(box.Id))
                continue;
            if (minX >= box.MaxX || maxX <= box.MinX)
                continue;
            if (minY + dy >= box.MaxY || maxY + dy <= box.MinY)
                continue;
            dy = box.MaxY + ClusterGap - minY;
        }

        return dy;
    }
}

internal readonly record struct HeldBox(string Id, double MinX, double MinY, double MaxX, double MaxY);

internal readonly record struct Reached(string Id, string? ParentId, int Order);

// Zero means the request gave no size so the stored size or the default is used.
internal readonly record struct MindmapArrangeSize(double Width, double Height);
