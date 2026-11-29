using System;
using System.Collections.Generic;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Trash;

/// <summary>Two sources claiming one kind would each believe they own the same rows. Construction fails before the first delete.</summary>
public sealed class TrashSourceRegistry
{
    private readonly Dictionary<string, ITrashSource> _sources = new(StringComparer.Ordinal);

    public TrashSourceRegistry(IEnumerable<ITrashSource> sources)
    {
        ArgumentNullException.ThrowIfNull(sources);

        foreach (var source in sources)
        {
            if (string.IsNullOrWhiteSpace(source.Kind))
                throw new InvalidOperationException($"Trash source {source.GetType().Name} has no kind.");

            if (!_sources.TryAdd(source.Kind, source))
            {
                throw new InvalidOperationException(
                    $"Trash kind '{source.Kind}' is claimed by both {_sources[source.Kind].GetType().Name} " +
                    $"and {source.GetType().Name}.");
            }
        }

        Kinds = [.. _sources.Keys];
    }

    public IReadOnlyCollection<string> Kinds { get; }

    public ITrashSource Resolve(string kind) =>
        _sources.TryGetValue(kind, out var source) ? source : throw new UnknownTrashKindException(kind);

    public bool Knows(string kind) => _sources.ContainsKey(kind);
}
