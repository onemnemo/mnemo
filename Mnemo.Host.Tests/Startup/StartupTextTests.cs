using System.Globalization;
using Mnemo.Host.Startup;

namespace Mnemo.Host.Tests.Startup;

/// <summary>The text of the dialogs shown before the app is up.</summary>
public sealed class StartupTextTests
{
    [Theory]
    [InlineData("nb-NO", "Mnemo kunne ikke starte")]
    [InlineData("de-DE", "Mnemo konnte nicht gestartet werden")]
    [InlineData("en-US", "Mnemo could not start")]
    [InlineData("fr-FR", "Mnemo could not start")]
    public void WithoutALocalizationService_ReadsTheFilesForTheSystemLanguage(string culture, string expected)
    {
        Assert.Equal(expected, StartupText.Get(null, "StartupFailedTitle", CultureInfo.GetCultureInfo(culture)));
    }

    [Fact]
    public void AnUnknownKey_ComesBackAsTheKey()
    {
        Assert.Equal("NoSuchKey", StartupText.Get(null, "NoSuchKey", CultureInfo.GetCultureInfo("en-US")));
    }
}
