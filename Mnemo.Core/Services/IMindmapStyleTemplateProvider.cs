using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Mindmap;

namespace Mnemo.Core.Services;

public interface IMindmapStyleTemplateProvider
{
    StyleTemplate Default { get; }

    IReadOnlyList<StyleTemplate> BuiltIns { get; }

    IReadOnlyList<StyleTemplate> UserTemplates { get; }

    IReadOnlyList<StyleTemplate> All { get; }

    StyleTemplate? ById(string? id);

    Task RefreshAsync(CancellationToken cancellationToken = default);

    Task SaveAsync(StyleTemplate template, CancellationToken cancellationToken = default);

    /// <summary>Built-ins cannot be deleted.</summary>
    Task DeleteAsync(string id, CancellationToken cancellationToken = default);
}
