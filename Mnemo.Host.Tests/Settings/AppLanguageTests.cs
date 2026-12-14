using System.Globalization;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Settings;
using static Mnemo.Host.Tests.Proofing.ProofingHttpHarness;

namespace Mnemo.Host.Tests.Settings;

public sealed class AppLanguageTests
{
    private static readonly string[] Shipped = ["en", "de", "es", "fr", "ja", "nb"];

    [Theory]
    [InlineData("nb-NO", "nb")]
    [InlineData("nb", "nb")]
    [InlineData("nn-NO", "nb")]
    [InlineData("no", "nb")]
    [InlineData("no-NO", "nb")]
    [InlineData("de-AT", "de")]
    [InlineData("es-MX", "es")]
    [InlineData("ja-JP", "ja")]
    [InlineData("en-GB", "en")]
    [InlineData("fr-FR", "fr")]
    [InlineData("fr-CA", "fr")]
    [InlineData("it-IT", "en")]
    [InlineData("", "en")]
    public void MatchesAShippedBundleByBaseLanguage(string tag, string expected)
        => Assert.Equal(expected, AppLanguage.Match(CultureInfo.GetCultureInfo(tag), Shipped));

    [Fact]
    public void PrefersTheFullTagWhenABundleShipsForIt()
    {
        string[] shipped = ["en", "pt", "pt-BR"];

        Assert.Equal("pt-BR", AppLanguage.Match(CultureInfo.GetCultureInfo("pt-BR"), shipped));
        Assert.Equal("pt", AppLanguage.Match(CultureInfo.GetCultureInfo("pt-PT"), shipped));
    }

    [Fact]
    public async Task StoresTheDetectedLanguageOnFirstLaunch()
    {
        var settings = new MemorySettings();

        var language = await AppLanguage.ResolveAsync(
            settings, new Localization(), CultureInfo.GetCultureInfo("de-DE"));

        Assert.Equal("de", language);
        Assert.Equal("de", await settings.GetAsync<string>(AppLanguage.SettingKey));
    }

    [Fact]
    public async Task KeepsEnglishForAnExistingProfileWithNoStoredLanguage()
    {
        var settings = new MemorySettings().Seed("Onboarding.Completed", true);

        var language = await AppLanguage.ResolveAsync(
            settings, new Localization(), CultureInfo.GetCultureInfo("de-DE"));

        Assert.Equal("en", language);
        Assert.False(await settings.ExistsAsync(AppLanguage.SettingKey));
    }

    [Fact]
    public async Task KeepsAStoredLanguageWhateverTheSystemSpeaks()
    {
        var settings = new MemorySettings().Seed(AppLanguage.SettingKey, "en");

        var language = await AppLanguage.ResolveAsync(
            settings, new Localization(), CultureInfo.GetCultureInfo("nb-NO"));

        Assert.Equal("en", language);
    }

    [Fact]
    public async Task ReadsTheSameLanguageOnEveryLaterCall()
    {
        var settings = new MemorySettings();

        var first = await AppLanguage.ResolveAsync(settings, new Localization(), CultureInfo.GetCultureInfo("ja-JP"));
        var second = await AppLanguage.ResolveAsync(settings, new Localization(), CultureInfo.GetCultureInfo("es-ES"));

        Assert.Equal("ja", first);
        Assert.Equal("ja", second);
    }

    private sealed class Localization : ILocalizationService
    {
        public string CurrentLanguage => "en";
        public event EventHandler? LanguageChanged { add { } remove { } }
        public string GetString(string key, string? ns = null) => key;
        public string T(string key, string? ns = null) => key;
        public Task<bool> SetLanguageAsync(string languageCode, CancellationToken cancellationToken = default)
            => Task.FromResult(true);
        public Task<IEnumerable<LanguageManifest>> GetAvailableLanguagesAsync()
            => Task.FromResult<IEnumerable<LanguageManifest>>(
                Shipped.Select(code => new LanguageManifest { Code = code, Name = code, NativeName = code }).ToList());
    }
}
