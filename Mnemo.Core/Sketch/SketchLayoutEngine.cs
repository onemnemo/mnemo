using System;
using System.Collections.Generic;
using System.Linq;

namespace Mnemo.Core.Sketch;

public sealed class SketchLayoutEngine
{
    private const double MinNodeWidth = 128;
    private const double MaxNodeWidth = 260;
    private const double NodeHorizontalPadding = 32;
    private const double NodeVerticalPadding = 18;
    private const double HorizontalGap = 80;
    private const double VerticalGap = 56;
    private const double Padding = 32;

    private const double GroupPadding = 24;
    private const double GroupLabelHeight = 20;

    public LaidOutSketchDiagram Layout(ResolvedSketchDiagram diagram)
    {
        var direction = diagram.Meta.Direction;
        var ranks = ComputeRanks(diagram);
        var nodeSizes = ComputeNodeSizes(diagram.Nodes);
        var byRank = GroupByRank(diagram.Nodes, ranks);

        List<LaidOutSketchNode> laidOutNodes = direction is SketchLayoutDirection.TopToBottom or SketchLayoutDirection.BottomToTop
            ? LayoutTopToBottom(diagram.Nodes, byRank, nodeSizes, direction)
            : LayoutLeftToRight(diagram.Nodes, byRank, nodeSizes, direction);

        if (direction is SketchLayoutDirection.RightToLeft)
            laidOutNodes = MirrorHorizontal(laidOutNodes);
        else if (direction is SketchLayoutDirection.BottomToTop)
            laidOutNodes = MirrorVertical(laidOutNodes);

        var byId = new Dictionary<string, LaidOutSketchNode>(laidOutNodes.Count, StringComparer.Ordinal);
        foreach (var n in laidOutNodes)
            byId[n.Id] = n;

        var laidOutEdges = BuildEdges(diagram.Edges, byId, direction);
        var laidOutGroups = BuildGroups(diagram.Groups, byId);

        double maxRight = 2 * Padding;
        double maxBottom = 2 * Padding;
        foreach (var n in laidOutNodes)
        {
            var r = n.X + n.Width + Padding;
            var b = n.Y + n.Height + Padding;
            if (r > maxRight) maxRight = r;
            if (b > maxBottom) maxBottom = b;
        }
        foreach (var g in laidOutGroups)
        {
            var r = g.X + g.Width + Padding;
            var b = g.Y + g.Height + Padding;
            if (r > maxRight) maxRight = r;
            if (b > maxBottom) maxBottom = b;
        }

        return new LaidOutSketchDiagram(direction, laidOutNodes, laidOutEdges, laidOutGroups, new SketchBounds(maxRight, maxBottom), diagram.Diagnostics);
    }

    private static Dictionary<string, NodeSize> ComputeNodeSizes(IReadOnlyList<ResolvedSketchNode> nodes)
    {
        var sizes = new Dictionary<string, NodeSize>(nodes.Count, StringComparer.Ordinal);
        foreach (var node in nodes)
        {
            var lines = SketchTextWrapping.WrapLabel(node.Label);
            double maxLineWidth = 0;
            foreach (var line in lines)
            {
                var w = SketchTextWrapping.MeasureLineWidth(line);
                if (w > maxLineWidth) maxLineWidth = w;
            }
            var width = Math.Clamp(maxLineWidth + NodeHorizontalPadding, MinNodeWidth, MaxNodeWidth);
            var height = Math.Max(48, lines.Count * SketchTextWrapping.LineHeight + NodeVerticalPadding);
            if (IsSquareNodeShape(node.Style.Shape))
            {
                var size = Math.Max(width, height);
                width = size;
                height = size;
            }
            sizes[node.Id] = new NodeSize(width, height, lines);
        }
        return sizes;
    }

    private static Dictionary<int, List<string>> GroupByRank(
        IReadOnlyList<ResolvedSketchNode> nodes,
        IReadOnlyDictionary<string, int> ranks)
    {
        var byRank = new Dictionary<int, List<string>>();
        foreach (var node in nodes)
        {
            var rank = ranks.TryGetValue(node.Id, out var r) ? r : 0;
            if (!byRank.TryGetValue(rank, out var list))
            {
                list = new List<string>();
                byRank[rank] = list;
            }
            list.Add(node.Id);
        }
        return byRank;
    }

    private static List<LaidOutSketchNode> LayoutLeftToRight(
        IReadOnlyList<ResolvedSketchNode> nodes,
        Dictionary<int, List<string>> byRank,
        Dictionary<string, NodeSize> nodeSizes,
        SketchLayoutDirection direction)
    {
        var rankMaxWidth = new Dictionary<int, double>();
        var rankTotalHeight = new Dictionary<int, double>();
        foreach (var (rank, ids) in byRank)
        {
            double maxW = 0;
            double totalH = 0;
            foreach (var id in ids)
            {
                var s = nodeSizes[id];
                if (s.Width > maxW) maxW = s.Width;
                totalH += s.Height;
            }
            totalH += Math.Max(0, ids.Count - 1) * VerticalGap;
            rankMaxWidth[rank] = maxW;
            rankTotalHeight[rank] = totalH;
        }

        var rankX = BuildCumulativeOffsets(rankMaxWidth, HorizontalGap);

        var maxTotalHeight = rankTotalHeight.Values.DefaultIfEmpty(0).Max();

        var result = new Dictionary<string, LaidOutSketchNode>(nodes.Count, StringComparer.Ordinal);
        foreach (var (rank, ids) in byRank)
        {
            var x = Padding + rankX[rank];
            var startY = Padding + (maxTotalHeight - rankTotalHeight[rank]) / 2;

            foreach (var id in ids)
            {
                var s = nodeSizes[id];
                result[id] = new LaidOutSketchNode(id, string.Empty, s.LabelLines, new ResolvedSketchStyle(), x, startY, s.Width, s.Height);
                startY += s.Height + VerticalGap;
            }
        }

        return nodes
            .Where(n => result.ContainsKey(n.Id))
            .Select(n =>
            {
                var laid = result[n.Id];
                return new LaidOutSketchNode(n.Id, n.Label, laid.LabelLines, n.Style, laid.X, laid.Y, laid.Width, laid.Height);
            })
            .ToList();
    }

    private static List<LaidOutSketchNode> LayoutTopToBottom(
        IReadOnlyList<ResolvedSketchNode> nodes,
        Dictionary<int, List<string>> byRank,
        Dictionary<string, NodeSize> nodeSizes,
        SketchLayoutDirection direction)
    {
        var rankMaxHeight = new Dictionary<int, double>();
        var rankTotalWidth = new Dictionary<int, double>();
        foreach (var (rank, ids) in byRank)
        {
            double maxH = 0;
            double totalW = 0;
            foreach (var id in ids)
            {
                var s = nodeSizes[id];
                if (s.Height > maxH) maxH = s.Height;
                totalW += s.Width;
            }
            totalW += Math.Max(0, ids.Count - 1) * HorizontalGap;
            rankMaxHeight[rank] = maxH;
            rankTotalWidth[rank] = totalW;
        }

        var rankY = BuildCumulativeOffsets(rankMaxHeight, VerticalGap);

        var maxTotalWidth = rankTotalWidth.Values.DefaultIfEmpty(0).Max();

        var result = new Dictionary<string, LaidOutSketchNode>(nodes.Count, StringComparer.Ordinal);
        foreach (var (rank, ids) in byRank)
        {
            var y = Padding + rankY[rank];
            var startX = Padding + (maxTotalWidth - rankTotalWidth[rank]) / 2;

            foreach (var id in ids)
            {
                var s = nodeSizes[id];
                result[id] = new LaidOutSketchNode(id, string.Empty, s.LabelLines, new ResolvedSketchStyle(), startX, y, s.Width, s.Height);
                startX += s.Width + HorizontalGap;
            }
        }

        return nodes
            .Where(n => result.ContainsKey(n.Id))
            .Select(n =>
            {
                var laid = result[n.Id];
                return new LaidOutSketchNode(n.Id, n.Label, laid.LabelLines, n.Style, laid.X, laid.Y, laid.Width, laid.Height);
            })
            .ToList();
    }

    private static List<LaidOutSketchEdge> BuildEdges(
        IReadOnlyList<ResolvedSketchEdge> edges,
        IReadOnlyDictionary<string, LaidOutSketchNode> byId,
        SketchLayoutDirection direction)
    {
        var result = new List<LaidOutSketchEdge>(edges.Count);
        foreach (var e in edges)
        {
            if (!byId.TryGetValue(e.SourceId, out var source) || !byId.TryGetValue(e.TargetId, out var target))
                continue;

            double x1, y1, x2, y2;
            if (direction is SketchLayoutDirection.TopToBottom or SketchLayoutDirection.BottomToTop)
            {
                x1 = source.X + source.Width / 2;
                y1 = source.Y + source.Height;
                x2 = target.X + target.Width / 2;
                y2 = target.Y;
            }
            else
            {
                x1 = source.X + source.Width;
                y1 = source.Y + source.Height / 2;
                x2 = target.X;
                y2 = target.Y + target.Height / 2;
            }

            result.Add(new LaidOutSketchEdge(e.Id, e.SourceId, e.TargetId, e.Direction, e.Label, e.Style, x1, y1, x2, y2));
        }
        return result;
    }

    private static Dictionary<string, int> ComputeRanks(ResolvedSketchDiagram diagram)
    {
        var ranks = new Dictionary<string, int>(diagram.Nodes.Count, StringComparer.Ordinal);
        foreach (var n in diagram.Nodes)
            ranks[n.Id] = 0;

        for (var i = 0; i < diagram.Nodes.Count; i++)
        {
            var changed = false;
            foreach (var edge in diagram.Edges)
            {
                if (!ranks.TryGetValue(edge.SourceId, out var sourceRank)
                    || !ranks.TryGetValue(edge.TargetId, out var targetRank))
                    continue;

                var nextRank = sourceRank + 1;
                if (nextRank <= targetRank)
                    continue;

                ranks[edge.TargetId] = nextRank;
                changed = true;
            }
            if (!changed)
                break;
        }

        return ranks;
    }

    private static bool IsSquareNodeShape(string? shape) =>
        string.Equals(shape, "circle", StringComparison.OrdinalIgnoreCase)
        || string.Equals(shape, "diamond", StringComparison.OrdinalIgnoreCase);

    private static Dictionary<int, double> BuildCumulativeOffsets(
        Dictionary<int, double> rankSizes,
        double gap)
    {
        if (rankSizes.Count == 0)
            return new Dictionary<int, double>();

        var maxRank = rankSizes.Keys.Max();
        var offsets = new Dictionary<int, double>(rankSizes.Count);
        double cumulative = 0;
        for (var rank = 0; rank <= maxRank; rank++)
        {
            offsets[rank] = cumulative;
            rankSizes.TryGetValue(rank, out var size);
            cumulative += size + gap;
        }
        return offsets;
    }

    private static List<LaidOutSketchNode> MirrorHorizontal(List<LaidOutSketchNode> nodes)
    {
        if (nodes.Count == 0) return nodes;
        var maxRight = nodes.Max(n => n.X + n.Width);
        return nodes.Select(n => n with { X = maxRight - n.X - n.Width }).ToList();
    }

    private static List<LaidOutSketchNode> MirrorVertical(List<LaidOutSketchNode> nodes)
    {
        if (nodes.Count == 0) return nodes;
        var maxBottom = nodes.Max(n => n.Y + n.Height);
        return nodes.Select(n => n with { Y = maxBottom - n.Y - n.Height }).ToList();
    }

    private static List<LaidOutSketchGroup> BuildGroups(
        IReadOnlyList<ResolvedSketchGroup> groups,
        IReadOnlyDictionary<string, LaidOutSketchNode> byId)
    {
        var result = new List<LaidOutSketchGroup>(groups.Count);
        foreach (var group in groups)
        {
            var members = group.NodeIds
                .Where(id => byId.ContainsKey(id))
                .Select(id => byId[id])
                .ToList();

            if (members.Count == 0)
                continue;

            var minX = members.Min(n => n.X) - GroupPadding;
            var minY = members.Min(n => n.Y) - GroupPadding - GroupLabelHeight;
            var maxX = members.Max(n => n.X + n.Width) + GroupPadding;
            var maxY = members.Max(n => n.Y + n.Height) + GroupPadding;

            result.Add(new LaidOutSketchGroup(
                group.Id,
                group.Label,
                group.Style,
                minX,
                minY,
                maxX - minX,
                maxY - minY));
        }
        return result;
    }

    private readonly record struct NodeSize(double Width, double Height, IReadOnlyList<string> LabelLines);
}
