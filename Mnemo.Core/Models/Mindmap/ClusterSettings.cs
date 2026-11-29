namespace Mnemo.Core.Models.Mindmap;

/// <summary>Null members use the algorithm defaults.</summary>
public sealed record LayoutOptions
{
    public double? NodeSpacing { get; init; }

    public double? RankSpacing { get; init; }

    public double? EdgeLength { get; init; }
}

/// <summary>Structure comes from hierarchy edges. Settings for roots that no longer exist are pruned on save.</summary>
public sealed record ClusterSettings
{
    public required string RootId { get; init; }

    /// <summary>Layout algorithm id from the open registry.</summary>
    public string LayoutAlgorithm { get; init; } = MindmapLayoutAlgorithms.Balanced;

    public LayoutOptions? Options { get; init; }

    /// <summary>Null uses the document default.</summary>
    public string? TemplateId { get; init; }
}
