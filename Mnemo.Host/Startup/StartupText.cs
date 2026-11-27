using System.Globalization;
using Mnemo.Core.Services;
using Mnemo.Host.Settings;
using Mnemo.Infrastructure.Services;

namespace Mnemo.Host.Startup;

/// <summary>
/// Text for the dialogs shown before the app is up. It uses the localization service when one has
/// loaded the saved language. Before that it reads the language files directly, for the system
/// language when the app ships it, and falls back to English.
/// </summary>
internal static class StartupText
{
    private const string Namespace = "App";

    private static readonly string[] Shipped = ["en", "de", "es", "ja", "nb"];

    private static ILocalizationService? _localization;

    /// <summary>Called once the server has loaded the saved language.</summary>
    public static void Use(ILocalizationService localization) => _localization = localization;

    public static string Get(string key) => Get(_localization, key, CultureInfo.CurrentUICulture);

    internal static string Get(ILocalizationService? localization, string key, CultureInfo systemCulture)
    {
        string? current = null;
        try
        {
            // A service with no language loaded yet answers with the key itself.
            var loaded = localization?.T(key, Namespace);
            if (!string.IsNullOrEmpty(loaded) && loaded != key)
                return loaded;

            current = localization?.CurrentLanguage;
        }
        catch
        {
            // A fault in the service must not replace the one being reported.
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
            // A fault reading the files must not replace the one being reported.
            return null;
        }
    }
}
