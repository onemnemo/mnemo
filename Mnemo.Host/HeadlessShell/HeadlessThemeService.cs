using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Settings;

namespace Mnemo.Host.HeadlessShell;

/// <summary>A stale catalog would reject every light or dark choice.</summary>
public sealed class HeadlessThemeService : IThemeService
{
    private const string ThemeSettingKey = "Appearance.Theme";
    private const string DefaultTheme = "Dark";

    /// <summary>A profile set up before dark became the default keeps Light. An update then does not flip its theme.</summary>
    private const string EarlierDefaultTheme = "Light";


    /// <summary>It is not in the catalog because only the client can resolve it.</summary>
    private const string SystemTheme = "System";

    private static readonly Dictionary<string, string> LegacyThemeNames = new(StringComparer.OrdinalIgnoreCase)
    {
        ["New-Dark"] = "Dark",
        ["Dawn"] = "Light",
        ["Noon"] = "Light",
        ["Dusk"] = "Dark",
        ["Ember"] = "Dark",
    };

    private readonly ISettingsService _settings;

    public HeadlessThemeService(ISettingsService settings)
    {
        _settings = settings;
    }

    public async Task ApplyThemeAsync(string themeName)
    {
        await _settings.SetAsync(ThemeSettingKey, await CanonicalizeAsync(themeName).ConfigureAwait(false))
            .ConfigureAwait(false);
    }

    public async Task<string> GetCurrentThemeAsync()
    {
        if (!await _settings.ExistsAsync(ThemeSettingKey).ConfigureAwait(false))
        {
            // Stored on first read. Finishing setup later cannot turn a new install light.
            var setUp = await _settings.GetAsync(ProfileSetup.OnboardingCompletedKey, false).ConfigureAwait(false);
            var initial = setUp ? EarlierDefaultTheme : DefaultTheme;
            await _settings.SetAsync(ThemeSettingKey, initial).ConfigureAwait(false);
            return initial;
        }

        var stored = await _settings.GetAsync(ThemeSettingKey, DefaultTheme).ConfigureAwait(false);
        return await CanonicalizeAsync(stored ?? DefaultTheme).ConfigureAwait(false);
    }

    private async Task<string> CanonicalizeAsync(string themeName)
    {
        if (LegacyThemeNames.TryGetValue(themeName, out var migrated))
            themeName = migrated;

        if (string.Equals(themeName, SystemTheme, StringComparison.OrdinalIgnoreCase))
            return SystemTheme;

        var available = await GetAllThemesAsync().ConfigureAwait(false);
        var match = available.FirstOrDefault(t => string.Equals(t.Name, themeName, StringComparison.OrdinalIgnoreCase));
        return match?.Name ?? DefaultTheme;
    }

    public Task<IEnumerable<ThemeManifest>> GetAllThemesAsync()
    {
        // Preview colors come from tokens.css in the order frame then canvas then line.
        // They are sRGB approximations of its oklch values.
        IEnumerable<ThemeManifest> themes =
        [
            new()
            {
                Name = "Light",
                DisplayName = "Light",
                Description = "Mnemo's default light theme",
                PreviewColors = ["#FBFBFB", "#FFFFFF", "#E3E3E3"],
            },
            new()
            {
                Name = "Dark",
                DisplayName = "Dark",
                Description = "Mnemo's dark theme",
                PreviewColors = ["#1E1E1E", "#181818", "#333333"],
            },
        ];
        return Task.FromResult(themes);
    }
}
