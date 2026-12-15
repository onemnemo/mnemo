using System.Globalization;
using Mnemo.Host.Startup;

namespace Mnemo.Host.Tests.Startup;

public sealed class StartupTextTests
{
    [Theory]
    [InlineData("nb-NO", "Mnemo kunne ikke starte")]
    [InlineData("de-DE", "Mnemo konnte nicht gestartet werden")]
    [InlineData("en-US", "Mnemo could not start")]
    [InlineData("it-IT", "Mnemo could not start")]
    public void WithoutALocalizationService_ReadsTheFilesForTheSystemLanguage(string culture, string expected)
    {
        Assert.Equal(expected, StartupText.Get(null, "StartupFailedTitle", CultureInfo.GetCultureInfo(culture)));
    }

    [Theory]
    [InlineData("en-US")]
    [InlineData("de-DE")]
    [InlineData("es-ES")]
    [InlineData("fr-FR")]
    [InlineData("ja-JP")]
    [InlineData("nb-NO")]
    public void TheNewerDataMessage_IsTranslatedForEveryShippedLanguage(string culture)
    {
        var text = StartupText.Get(null, "NewerDataBody", CultureInfo.GetCultureInfo(culture));

        Assert.NotEqual("NewerDataBody", text);
        Assert.Contains("Mnemo", text);
        Assert.True(culture == "en-US" || text != StartupText.Get(null, "NewerDataBody", CultureInfo.GetCultureInfo("en-US")));
    }

    [Fact]
    public void AnUnknownKey_ComesBackAsTheKey()
    {
        Assert.Equal("NoSuchKey", StartupText.Get(null, "NoSuchKey", CultureInfo.GetCultureInfo("en-US")));
    }
}
