namespace Mnemo.Core.Services;

public interface ITranslationSourceRegistry
{
    /// <summary>Order matters. Later sources override earlier ones for the same key.</summary>
    void Add(ITranslationSource source);
}
