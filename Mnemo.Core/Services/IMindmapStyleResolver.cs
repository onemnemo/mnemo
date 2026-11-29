using System.Collections.Generic;
using Mnemo.Core.Models.Mindmap;

namespace Mnemo.Core.Services;

/// <summary>Element overrides win over template rules. Template rules win over theme defaults.</summary>
public interface IMindmapStyleResolver
{
    /// <summary>The template chain is walked most specific first.</summary>
    ResolvedStyle Resolve(ElementStyle? own, StyleContext context, IReadOnlyList<StyleTemplate> templateChain);
}
