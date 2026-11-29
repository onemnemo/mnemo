using System;
using System.Text.Json;
using Mnemo.Host.Updates;
using Xunit;

namespace Mnemo.Host.Tests.Updates;

public sealed class UpdateStatusWireTests
{
    private static readonly JsonSerializerOptions WireJson = new(JsonSerializerDefaults.Web);

    [Theory]
    [InlineData(UpdateStage.Idle, "Idle")]
    [InlineData(UpdateStage.Checking, "Checking")]
    [InlineData(UpdateStage.UpToDate, "UpToDate")]
    [InlineData(UpdateStage.Available, "Available")]
    [InlineData(UpdateStage.Downloading, "Downloading")]
    [InlineData(UpdateStage.Ready, "Ready")]
    [InlineData(UpdateStage.Failed, "Failed")]
    public void EveryStageIsWrittenByName(UpdateStage stage, string expected)
    {
        Assert.Equal($"\"{expected}\"", JsonSerializer.Serialize(stage, WireJson));
    }

    [Fact]
    public void NoStageIsLeftOut()
    {
        Assert.Equal(7, Enum.GetValues<UpdateStage>().Length);
    }

    [Fact]
    public void TheStatusCarriesTheStageNameAndTheNamesTheClientMirrors()
    {
        var status = new UpdateStatus(
            UpdateStage.Available,
            "0.8.0-beta+3f2a1b9",
            "beta",
            "nightly",
            SupportsInAppApply: true,
            AwaitingChannelCatchUp: false,
            LastCheckedUtc: new DateTime(2026, 8, 16, 12, 0, 0, DateTimeKind.Utc),
            AvailableVersion: "0.9.0",
            ReleaseNotesMarkdown: null,
            DownloadProgress: 40,
            ShouldPrompt: true,
            Skipped: false,
            Error: null);

        var wire = JsonSerializer.Serialize(status, WireJson);

        Assert.Contains("\"stage\":\"Available\"", wire);
        Assert.Contains("\"runningChannel\":\"nightly\"", wire);
        Assert.Contains("\"supportsInAppApply\":true", wire);
        Assert.Contains("\"awaitingChannelCatchUp\":false", wire);
        Assert.Contains("\"shouldPrompt\":true", wire);
        Assert.Contains("\"skipped\":false", wire);
        Assert.Contains("\"availableVersion\":\"0.9.0\"", wire);
        Assert.Contains("\"downloadProgress\":40", wire);
        Assert.Contains("\"lastCheckedUtc\":", wire);
        Assert.Contains("\"releaseNotesMarkdown\":null", wire);
        Assert.Contains("\"error\":null", wire);
    }
}
