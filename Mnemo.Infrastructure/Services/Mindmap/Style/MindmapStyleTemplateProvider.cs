using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;

namespace Mnemo.Infrastructure.Services.Mindmap.Style;

/// <summary>Lock-free reads come from an immutable snapshot that refresh swaps in.</summary>
public sealed class MindmapStyleTemplateProvider : IMindmapStyleTemplateProvider
{
    private readonly IMindmapStore _store;
    private volatile Snapshot _snapshot = Snapshot.Build(Array.Empty<StyleTemplate>());

    public MindmapStyleTemplateProvider(IMindmapStore store) => _store = store;

    public StyleTemplate Default => MindmapBuiltInTemplates.Default;

    public IReadOnlyList<StyleTemplate> BuiltIns => MindmapBuiltInTemplates.All;

    public IReadOnlyList<StyleTemplate> UserTemplates => _snapshot.User;

    public IReadOnlyList<StyleTemplate> All => _snapshot.All;

    public StyleTemplate? ById(string? id) =>
        id is not null && _snapshot.ById.TryGetValue(id, out var template) ? template : null;

    public async Task RefreshAsync(CancellationToken cancellationToken = default) =>
        _snapshot = Snapshot.Build(await _store.GetStyleTemplatesAsync(cancellationToken).ConfigureAwait(false));

    public async Task SaveAsync(StyleTemplate template, CancellationToken cancellationToken = default)
    {
        await _store.SaveStyleTemplateAsync(template, cancellationToken).ConfigureAwait(false);
        await RefreshAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task DeleteAsync(string id, CancellationToken cancellationToken = default)
    {
        // Built-ins are not in the store so deleting one is a no-op.
        await _store.DeleteStyleTemplateAsync(id, cancellationToken).ConfigureAwait(false);
        await RefreshAsync(cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Built-ins come first and then user templates.</summary>
    private sealed class Snapshot
    {
        private Snapshot(IReadOnlyList<StyleTemplate> user, IReadOnlyList<StyleTemplate> all, IReadOnlyDictionary<string, StyleTemplate> byId)
        {
            User = user;
            All = all;
            ById = byId;
        }

        public IReadOnlyList<StyleTemplate> User { get; }

        public IReadOnlyList<StyleTemplate> All { get; }

        public IReadOnlyDictionary<string, StyleTemplate> ById { get; }

        public static Snapshot Build(IReadOnlyList<StyleTemplate> user)
        {
            var all = new List<StyleTemplate>(MindmapBuiltInTemplates.All);
            all.AddRange(user);

            var byId = new Dictionary<string, StyleTemplate>(all.Count);
            foreach (var template in all)
                byId[template.Id] = template; // A user id matching a built-in overrides it.

            return new Snapshot(user, all, byId);
        }
    }
}
