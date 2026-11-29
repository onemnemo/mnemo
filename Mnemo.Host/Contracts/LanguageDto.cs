using Mnemo.Core.Models;

namespace Mnemo.Host.Contracts;

/// <summary>Mirrored by hand in mnemo-web/src/i18n and must change with it.</summary>
public sealed record LanguageDto(string Code, string Name, string NativeName)
{
    public static LanguageDto FromManifest(LanguageManifest manifest)
        => new(manifest.Code, manifest.Name, manifest.NativeName);
}
