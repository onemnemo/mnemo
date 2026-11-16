using System.Text.Json;
using Mnemo.Host.Settings;
using Xunit;

namespace Mnemo.Host.Tests.Settings;

public sealed class TagColoursSettingTests
{
    private static JsonElement Text(string value) =>
        JsonDocument.Parse(JsonSerializer.Serialize(value)).RootElement;

    [Theory]
    [InlineData("")]
    [InlineData("{}")]
    [InlineData("""{"bio":25,"constructor":195}""")]
    public void AMapOfTagNamesToNumbersIsAccepted(string raw)
    {
        Assert.Null(SettingsEndpoints.RejectBadTagColours("Notes.TagColours", Text(raw)));
    }

    [Theory]
    [InlineData("not json")]
    [InlineData("[1,2]")]
    [InlineData("\"text\"")]
    [InlineData("""{"bio":"red"}""")]
    [InlineData("""{"bio":{"h":1}}""")]
    public void AnythingElseIsRefused(string raw)
    {
        Assert.NotNull(SettingsEndpoints.RejectBadTagColours("Notes.TagColours", Text(raw)));
    }

    [Fact]
    public void AMapOverTheSizeLimitIsRefused()
    {
        var raw = "{\"" + new string('a', 70_000) + "\":1}";
        Assert.NotNull(SettingsEndpoints.RejectBadTagColours("Notes.TagColours", Text(raw)));
    }

    [Fact]
    public void OtherKeysAreLeftAlone()
    {
        Assert.Null(SettingsEndpoints.RejectBadTagColours("Editor.Width", Text("not json")));
    }
}
