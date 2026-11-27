using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Chrome;
using Mnemo.Host.Tests.I18n;

namespace Mnemo.Host.Tests.Chrome;

/// <summary>The macOS menu text. The menu itself needs a Mac, the lookup does not.</summary>
public sealed class MacMenuLabelsTests
{
    [Fact]
    public void WithoutALocalizationService_UsesEnglish()
    {
        var labels = MacMenuLabels.From(null);

        Assert.Equal("Mnemo", labels.AppName);
        Assert.Equal("Quit Mnemo", labels.Quit);
        Assert.Equal("Select All", labels.SelectAll);
    }

    [Fact]
    public void ALabelTheServiceDoesNotHave_FallsBackToEnglish()
    {
        var labels = MacMenuLabels.From(new Translations(new Dictionary<string, string> { ["MacMenuQuit"] = "Mnemo beenden" }));

        Assert.Equal("Mnemo beenden", labels.Quit);
        Assert.Equal("Hide Mnemo", labels.Hide);
    }

    [Theory]
    [InlineData("en")]
    [InlineData("de")]
    [InlineData("es")]
    [InlineData("ja")]
    [InlineData("nb")]
    public async Task EveryShippedLanguage_HasAWordForEveryLabel(string culture)
    {
        var bundle = await ServedTranslationBundle.FromHostComposition().LoadAsync(culture);
        var app = bundle["App"];
        var labels = MacMenuLabels.From(new Translations(app));
        var english = MacMenuLabels.From(null);

        foreach (var key in new[] { "Hide", "HideOthers", "ShowAll", "Quit", "Edit", "Undo", "Redo", "Cut", "Copy", "Paste", "SelectAll" })
            Assert.True(app.ContainsKey("MacMenu" + key), $"{culture} has no MacMenu{key}");

        if (culture == "en")
            Assert.Equal(english, labels);
        else
            Assert.NotEqual(english.Quit, labels.Quit);
    }

    private sealed class Translations(IReadOnlyDictionary<string, string> app) : ILocalizationService
    {
        public string GetString(string key, string? ns = null) => ns == "App" && app.TryGetValue(key, out var value) ? value : key;

        public string T(string key, string? ns = null) => GetString(key, ns);

        public string CurrentLanguage => "en";

        public event EventHandler? LanguageChanged
        {
            add { }
            remove { }
        }

        public Task<bool> SetLanguageAsync(string languageCode, CancellationToken cancellationToken = default) => Task.FromResult(true);

        public Task<IEnumerable<LanguageManifest>> GetAvailableLanguagesAsync() => Task.FromResult<IEnumerable<LanguageManifest>>([]);
    }
}
