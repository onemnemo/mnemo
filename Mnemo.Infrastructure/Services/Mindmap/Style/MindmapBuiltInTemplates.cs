using System.Collections.Generic;
using System.Linq;
using Mnemo.Core.Models.Mindmap;

namespace Mnemo.Infrastructure.Services.Mindmap.Style;

public static class MindmapBuiltInTemplates
{
    public const string DefaultId = "dawn-classic";

    public static StyleTemplate DawnClassic { get; } = new()
    {
        Id = "dawn-classic",
        Name = "Dawn Classic",
        RootStyle = new ElementStyle
        {
            Fill = MindmapStyleTokens.Solid,
            TextColor = MindmapStyleTokens.OnSolid,
            NodeShape = NodeShape.Card,
            FontScale = FontScale.L,
        },
        DepthRules = new[]
        {
            new DepthRule { MinDepth = 1, MaxDepth = 1, Style = new ElementStyle { NodeShape = NodeShape.Card, FontScale = FontScale.M } },
            new DepthRule { MinDepth = 2, Style = new ElementStyle { NodeShape = NodeShape.Plain, FontScale = FontScale.S } },
        },
        BranchColors = BranchColorMode.None,
    };

    public static StyleTemplate RainbowBranches { get; } = new()
    {
        Id = "rainbow-branches",
        Name = "Rainbow Branches",
        RootStyle = new ElementStyle
        {
            Fill = MindmapStyleTokens.Solid,
            TextColor = MindmapStyleTokens.OnSolid,
            NodeShape = NodeShape.Card,
            FontScale = FontScale.L,
        },
        DepthRules = new[]
        {
            new DepthRule { MinDepth = 1, Style = new ElementStyle { NodeShape = NodeShape.Pill } },
        },
        BranchColors = BranchColorMode.ByBranch,
    };

    public static StyleTemplate Monochrome { get; } = new()
    {
        Id = "monochrome",
        Name = "Monochrome",
        RootStyle = new ElementStyle
        {
            Fill = MindmapStyleTokens.SurfaceAlt,
            TextColor = MindmapStyleTokens.TextPrimary,
            Stroke = MindmapStyleTokens.Stroke,
            NodeShape = NodeShape.Card,
            FontScale = FontScale.L,
        },
        DepthRules = new[]
        {
            new DepthRule { MinDepth = 1, Style = new ElementStyle { NodeShape = NodeShape.Outline, TextColor = MindmapStyleTokens.TextPrimary } },
        },
        BranchColors = BranchColorMode.None,
    };

    public static StyleTemplate Study { get; } = new()
    {
        Id = "study",
        Name = "Study",
        RootStyle = new ElementStyle
        {
            Fill = MindmapStyleTokens.Solid,
            TextColor = MindmapStyleTokens.OnSolid,
            NodeShape = NodeShape.Card,
            FontScale = FontScale.XL,
        },
        DepthRules = new[]
        {
            new DepthRule { MinDepth = 1, MaxDepth = 1, Style = new ElementStyle { NodeShape = NodeShape.Card, FontScale = FontScale.L } },
            new DepthRule { MinDepth = 2, Style = new ElementStyle { NodeShape = NodeShape.Pill, FontScale = FontScale.M } },
        },
        BranchColors = BranchColorMode.ByBranch,
        LayoutDefaults = new LayoutOptions { NodeSpacing = 32, RankSpacing = 120 },
    };

    public static StyleTemplate OrgChart { get; } = new()
    {
        Id = "org-chart",
        Name = "Org Chart",
        RootStyle = new ElementStyle
        {
            Fill = MindmapStyleTokens.Solid,
            TextColor = MindmapStyleTokens.OnSolid,
            NodeShape = NodeShape.Card,
            FontScale = FontScale.L,
        },
        DepthRules = new[]
        {
            new DepthRule { MinDepth = 1, Style = new ElementStyle { NodeShape = NodeShape.Card } },
        },
        BranchColors = BranchColorMode.None,
        EdgeDefaults = new EdgeStyle { Routing = EdgeRouting.Orthogonal, Line = LineStyle.Solid },
    };

    public static StyleTemplate Blueprint { get; } = new()
    {
        Id = "blueprint",
        Name = "Blueprint",
        RootStyle = new ElementStyle
        {
            Fill = MindmapStyleTokens.Surface,
            TextColor = MindmapStyleTokens.TextPrimary,
            Stroke = MindmapStyleTokens.Accent,
            NodeShape = NodeShape.Outline,
            FontScale = FontScale.L,
        },
        DepthRules = new[]
        {
            new DepthRule { MinDepth = 1, Style = new ElementStyle { NodeShape = NodeShape.Outline, Stroke = MindmapStyleTokens.Stroke } },
        },
        BranchColors = BranchColorMode.None,
        EdgeDefaults = new EdgeStyle { Line = LineStyle.Dashed, Routing = EdgeRouting.Curve },
    };

    private static readonly IReadOnlyList<StyleTemplate> _all = new[]
    {
        DawnClassic, RainbowBranches, Monochrome, Study, OrgChart, Blueprint,
    };

    private static readonly IReadOnlyDictionary<string, StyleTemplate> _byId = _all.ToDictionary(t => t.Id);

    /// <summary>In gallery order.</summary>
    public static IReadOnlyList<StyleTemplate> All => _all;

    public static StyleTemplate Default => DawnClassic;

    public static StyleTemplate? ById(string? id) => id is not null && _byId.TryGetValue(id, out var template) ? template : null;
}
