using System;
using System.Collections.Generic;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Mindmap.Style;

/// <summary>The first non-null value wins. Element overrides come first and then each template in chain order.</summary>
public sealed class MindmapStyleResolver : IMindmapStyleResolver
{
    /// <summary>Canvas paper rather than a colour laid on it.</summary>
    private static readonly HashSet<string> PaperFills = new(StringComparer.Ordinal)
    {
        MindmapStyleTokens.Surface,
        MindmapStyleTokens.SurfaceAlt,
        MindmapStyleTokens.Stroke,
    };

    public ResolvedStyle Resolve(ElementStyle? own, StyleContext context, IReadOnlyList<StyleTemplate> templateChain)
    {
        var chain = templateChain ?? Array.Empty<StyleTemplate>();

        string? fill = own?.Fill;
        string? stroke = own?.Stroke;
        string? text = own?.TextColor;
        FontScale? font = own?.FontScale;
        NodeShape? shape = own?.NodeShape;
        string? icon = own?.Icon;

        string? branchColor = null;
        var branchColored = context.Depth >= 1 && context.BranchIndex >= 0;
        if (branchColored)
        {
            foreach (var template in chain)
            {
                if (template.BranchColors == BranchColorMode.ByBranch)
                {
                    branchColor = MindmapStyleTokens.Palette((context.BranchIndex % MindmapStyleTokens.PaletteSize) + 1);
                    break;
                }
            }
        }

        // Free elements skip template rules.
        if (context.Depth >= 0)
        {
            foreach (var template in chain)
            {
                var rule = context.IsRoot ? template.RootStyle : DepthRuleStyle(template, context.Depth);

                fill ??= rule?.Fill;
                text ??= rule?.TextColor;
                font ??= rule?.FontScale;
                shape ??= rule?.NodeShape;
                icon ??= rule?.Icon;

                // An explicit template stroke beats the automatic branch color.
                var templateStroke = rule?.Stroke;
                if (templateStroke is null && branchColor is not null && template.BranchColors == BranchColorMode.ByBranch)
                    templateStroke = branchColor;
                stroke ??= templateStroke;
            }
        }

        if (branchColor is not null)
            stroke ??= branchColor;

        // On a root card an element stroke replaces a colour fill. A paper fill keeps the ring.
        if (context.IsRoot
            && own?.Stroke is not null
            && (shape ?? NodeShape.Card) == NodeShape.Card
            && fill is not null
            && !PaperFills.Contains(fill))
        {
            fill = own.Stroke;
        }

        return new ResolvedStyle
        {
            Fill = fill ?? MindmapStyleTokens.Surface,
            Stroke = stroke ?? MindmapStyleTokens.Stroke,
            TextColor = text ?? MindmapStyleTokens.TextPrimary,
            FontScale = font ?? FontScale.M,
            NodeShape = shape ?? NodeShape.Card,
            Icon = icon,
            BranchColor = branchColor,
        };
    }

    private static ElementStyle? DepthRuleStyle(StyleTemplate template, int depth)
    {
        foreach (var rule in template.DepthRules)
        {
            if (depth >= rule.MinDepth && (rule.MaxDepth is null || depth <= rule.MaxDepth))
                return rule.Style;
        }
        return null;
    }
}
