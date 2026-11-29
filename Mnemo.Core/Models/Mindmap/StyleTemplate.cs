using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models.Mindmap;

public enum BranchColorMode
{
    None,

    /// <summary>Each depth-1 branch takes a palette color. Its descendants inherit it.</summary>
    ByBranch,
}

/// <summary>Rules are evaluated in list order. The first matching rule is used.</summary>
public sealed record DepthRule
{
    public int MinDepth { get; init; }

    /// <summary>Null means open-ended. It applies to this depth and deeper.</summary>
    public int? MaxDepth { get; init; }

    /// <summary>Null members inherit further down the cascade.</summary>
    public required ElementStyle Style { get; init; }
}

/// <summary>Per-element overrides sit above it and survive template switches. A .mnemo export embeds the referenced templates so maps stay portable.</summary>
public sealed record StyleTemplate
{
    public required string Id { get; init; }

    public required string Name { get; init; }

    public ElementStyle? RootStyle { get; init; }

    public IReadOnlyList<DepthRule> DepthRules { get; init; } = Array.Empty<DepthRule>();

    public BranchColorMode BranchColors { get; init; } = BranchColorMode.None;

    public EdgeStyle? EdgeDefaults { get; init; }

    public LayoutOptions? LayoutDefaults { get; init; }
}
