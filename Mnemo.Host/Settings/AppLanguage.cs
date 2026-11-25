using System.Globalization;
using Mnemo.Core.Services;

namespace Mnemo.Host.Settings;

/// <summary>
/// The one place that decides the app language. A stored choice always wins. A new profile, one
/// that has not finished onboarding, picks the system UI language once and stores it. An existing
/// profile with no stored choice stays on English.
/// </summary>
public static class AppLanguage
{
    public const string SettingKey = "App.Language";
    public const string Fallback = "en";
    private const string OnboardingCompletedKey = "Onboarding.Completed";

    /// <summary>The stored language, or the detected one stored on the way out when none exists yet.</summary>
    public static async Task<string> ResolveAsync(
        ISettingsService settings, ILocalizationService localization, CultureInfo? systemCulture = null)
    {
        if (await settings.ExistsAsync(SettingKey).ConfigureAwait(false))
        {
            var stored = await settings.GetAsync<string>(SettingKey, Fallback).ConfigureAwait(false);
            return string.IsNullOrWhiteSpace(stored) ? Fallback : stored;
        }

        if (await settings.GetAsync(OnboardingCompletedKey, false).ConfigureAwait(false))
            return Fallback;

        var shipped = (await localization.GetAvailableLanguagesAsync().ConfigureAwait(false))
            .Select(language => language.Code)
            .ToList();
        var detected = Match(systemCulture ?? CultureInfo.CurrentUICulture, shipped);
        await settings.SetAsync(SettingKey, detected).ConfigureAwait(false);
        return detected;
    }

    /// <summary>
    /// Picks a shipped language for a culture, by full tag and then by base language. Norwegian
    /// Bokmal, Nynorsk and the generic Norwegian tag all read the Bokmal bundle.
    /// </summary>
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
