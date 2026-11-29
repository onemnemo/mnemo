using System.Globalization;
using Mnemo.Core.Services;

namespace Mnemo.Host.Settings;

// A new profile takes the system UI language once and an existing one stays on English.
public static class AppLanguage
{
    public const string SettingKey = "App.Language";
    public const string Fallback = "en";

    public static async Task<string> ResolveAsync(
        ISettingsService settings, ILocalizationService localization, CultureInfo? systemCulture = null)
    {
        if (await settings.ExistsAsync(SettingKey).ConfigureAwait(false))
        {
            var stored = await settings.GetAsync<string>(SettingKey, Fallback).ConfigureAwait(false);
            return string.IsNullOrWhiteSpace(stored) ? Fallback : stored;
        }

        if (await settings.GetAsync(ProfileSetup.OnboardingCompletedKey, false).ConfigureAwait(false))
            return Fallback;

        var shipped = (await localization.GetAvailableLanguagesAsync().ConfigureAwait(false))
            .Select(language => language.Code)
            .ToList();
        var detected = Match(systemCulture ?? CultureInfo.CurrentUICulture, shipped);
        await settings.SetAsync(SettingKey, detected).ConfigureAwait(false);
        return detected;
    }

    // Nynorsk and the generic Norwegian tag read the Bokmal bundle.
    public static string Match(CultureInfo culture, IReadOnlyCollection<string> shipped)
    {
        var tag = culture.Name;
        if (string.IsNullOrEmpty(tag))
            return Fallback;

        if (Find(shipped, tag) is { } exact)
            return exact;

        var separator = tag.IndexOf('-');
        var baseLanguage = separator < 0 ? tag : tag[..separator];
        if (baseLanguage is "no" or "nn" or "nob" or "nno")
            baseLanguage = "nb";

        return Find(shipped, baseLanguage) ?? Fallback;
    }

    private static string? Find(IReadOnlyCollection<string> shipped, string tag)
        => shipped.FirstOrDefault(code => string.Equals(code, tag, StringComparison.OrdinalIgnoreCase));
}
