using System.Globalization;
using Mnemo.Core.Services;
using Mnemo.Host.Settings;
using Mnemo.Infrastructure.Services;

namespace Mnemo.Host.Startup;

// Language files are read directly because the localization service is not loaded yet.
internal static class StartupText
{
    private const string Namespace = "App";

    private static readonly string[] Shipped = ["en", "de", "es", "fr", "ja", "nb"];

    private static ILocalizationService? _localization;

    public static void Use(ILocalizationService localization) => _localization = localization;

    public static string Get(string key) => Get(_localization, key, CultureInfo.CurrentUICulture);

    internal static string Get(ILocalizationService? localization, string key, CultureInfo systemCulture)
    {
        string? current = null;
        try
        {
            // A service with no language loaded answers with the key itself.
            var loaded = localization?.T(key, Namespace);
            if (!string.IsNullOrEmpty(loaded) && loaded != key)
                return loaded;

            current = localization?.CurrentLanguage;
        }
        catch
        {
            // A service fault must not replace the one being reported.
        }

        var language = string.IsNullOrEmpty(current) ? AppLanguage.Match(systemCulture, Shipped) : current;
        return FromFiles(language, key) ?? FromFiles(AppLanguage.Fallback, key) ?? key;
    }

    private static string? FromFiles(string language, string key)
    {
        try
        {
            var bundle = new EmbeddedBuiltInTranslationSource().GetTranslationsForCulture(language);
            return bundle.TryGetValue(Namespace, out var keys) && keys.TryGetValue(key, out var text) ? text : null;
        }
        catch
        {
            // A file fault must not replace the one being reported.
            return null;
        }
    }
}
