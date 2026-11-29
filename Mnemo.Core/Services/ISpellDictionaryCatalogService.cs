namespace Mnemo.Core.Services;

public interface ISpellDictionaryCatalogService
{
    bool TryResolve(string languageCode, out string affPath, out string dicPath);
}
