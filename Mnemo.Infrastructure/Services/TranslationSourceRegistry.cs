using System.Collections.Generic;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services;

/// <summary>Add sources before LocalizationService is constructed.</summary>
public class TranslationSourceRegistry : ITranslationSourceRegistry
{
    private readonly List<ITranslationSource> _sources = new();

    /// <summary>Later sources override earlier ones for the same key.</summary>
    public IReadOnlyList<ITranslationSource> Sources => _sources;

    /// <inheritdoc />
    public void Add(ITranslationSource source)
    {
        _sources.Add(source);
    }
}
