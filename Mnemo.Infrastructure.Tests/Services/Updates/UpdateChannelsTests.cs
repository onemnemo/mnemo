using Mnemo.Infrastructure.Services.Updates;
using NuGet.Versioning;

namespace Mnemo.Infrastructure.Tests.Services.Updates;

public class UpdateChannelsTests
{
    [Theory]
    [InlineData("0.9.0", UpdateChannels.Stable)]
    [InlineData("1.0.0", UpdateChannels.Stable)]
    [InlineData("0.9.1", UpdateChannels.Stable)]
    [InlineData("0.9.0-beta.1", UpdateChannels.Beta)]
    [InlineData("0.9.0-rc.1", UpdateChannels.Beta)]
    [InlineData("0.9.0-alpha.1", UpdateChannels.Nightly)]
    [InlineData("0.9.0-nightly.20260816", UpdateChannels.Nightly)]
    [InlineData("0.9.0-dev.4", UpdateChannels.Nightly)]
    public void ForVersion_MapsAReleaseOntoItsTrack(string version, string expected) =>
        Assert.Equal(expected, UpdateChannels.ForVersion(SemanticVersion.Parse(version)));

    [Fact]
    public void ForVersion_TreatsAnUnknownPrereleaseLabelAsBeta() =>
        Assert.Equal(UpdateChannels.Beta, UpdateChannels.ForVersion(SemanticVersion.Parse("0.9.0-preview.2")));

    [Fact]
    public void ForVersion_IgnoresBuildMetadata() =>
        Assert.Equal(UpdateChannels.Stable, UpdateChannels.ForVersion(SemanticVersion.Parse("0.9.0+abcdef1")));

    [Theory]
    [InlineData("stable")]
    [InlineData("STABLE")]
    [InlineData("  stable  ")]
    public void Normalize_AcceptsTheNameHoweverItWasStored(string stored) =>
        Assert.Equal(UpdateChannels.Stable, UpdateChannels.Normalize(stored));

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("canary")]
    [InlineData("alpha")]
    public void Normalize_FallsBackToStable(string? stored) =>
        Assert.Equal(UpdateChannels.Stable, UpdateChannels.Normalize(stored));

    [Fact]
    public void Normalize_DoesNotAcceptAVersionStateAsAChannel() =>
        Assert.DoesNotContain("alpha", UpdateChannels.All);

    [Theory]
    [InlineData(UpdateChannels.Stable, UpdateChannels.Stable, true)]
    [InlineData(UpdateChannels.Stable, UpdateChannels.Beta, false)]
    [InlineData(UpdateChannels.Stable, UpdateChannels.Nightly, false)]
    [InlineData(UpdateChannels.Beta, UpdateChannels.Stable, true)]
    [InlineData(UpdateChannels.Beta, UpdateChannels.Beta, true)]
    [InlineData(UpdateChannels.Beta, UpdateChannels.Nightly, false)]
    [InlineData(UpdateChannels.Nightly, UpdateChannels.Stable, true)]
    [InlineData(UpdateChannels.Nightly, UpdateChannels.Beta, true)]
    [InlineData(UpdateChannels.Nightly, UpdateChannels.Nightly, true)]
    public void Offers_LetsEachChannelSeeItsOwnBuildsAndEveryCalmerOne(
        string selected,
        string released,
        bool expected) =>
        Assert.Equal(expected, UpdateChannels.Offers(selected, released));

    [Fact]
    public void IsAwaitingCatchUp_IsTrueForABetaBuildFollowingStable() =>
        Assert.True(UpdateChannels.IsAwaitingCatchUp(UpdateChannels.Stable, SemanticVersion.Parse("0.9.0-beta.2"), nothingNewerFound: false));

    [Theory]
    [InlineData(UpdateChannels.Stable, "0.9.0")]
    [InlineData(UpdateChannels.Beta, "0.9.0-beta.2")]
    [InlineData(UpdateChannels.Beta, "0.9.0")]
    [InlineData(UpdateChannels.Nightly, "0.9.0-nightly.3")]
    [InlineData(UpdateChannels.Nightly, "0.9.0-rc.1")]
    public void IsAwaitingCatchUp_IsFalseWhenTheChannelCanStillOfferSomething(string selected, string current) =>
        Assert.False(UpdateChannels.IsAwaitingCatchUp(selected, SemanticVersion.Parse(current), nothingNewerFound: false));

    [Theory]
    [InlineData(UpdateChannels.Nightly, "0.8.0-rc.1")]
    [InlineData(UpdateChannels.Nightly, "0.8.0")]
    public void IsAwaitingCatchUp_IsTrueWhenACheckFindsNothingOnAnotherTrack(string selected, string current) =>
        Assert.True(UpdateChannels.IsAwaitingCatchUp(selected, SemanticVersion.Parse(current), nothingNewerFound: true));

    [Theory]
    [InlineData(UpdateChannels.Beta, "0.9.0")]
    [InlineData(UpdateChannels.Beta, "0.9.0-rc.1")]
    [InlineData(UpdateChannels.Stable, "0.9.0")]
    [InlineData(UpdateChannels.Nightly, "0.9.1-nightly.1")]
    public void IsAwaitingCatchUp_IsFalseWhenTheFeedCarriesTheRunningBuildsTrack(string selected, string current) =>
        Assert.False(UpdateChannels.IsAwaitingCatchUp(selected, SemanticVersion.Parse(current), nothingNewerFound: true));

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void IsAwaitingCatchUp_IsFalseWithoutAVersion(bool nothingNewerFound) =>
        Assert.False(UpdateChannels.IsAwaitingCatchUp(UpdateChannels.Nightly, null, nothingNewerFound));

    [Theory]
    [InlineData("0.9.0", "0.9.0")]
    [InlineData("0.9.0-beta.1", "0.9.0-beta.1")]
    [InlineData("0.9.0+3f2a1b9", "0.9.0")]
    [InlineData("0.9.0-beta.1+3f2a1b9", "0.9.0-beta.1")]
    public void ParseVersion_ReadsWhatTheBuildStamped(string informational, string expected) =>
        Assert.Equal(expected, VelopackUpdateService.ParseVersion(informational)?.ToString());

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("not a version")]
    public void ParseVersion_AnswersNothingRatherThanGuessing(string? informational) =>
        Assert.Null(VelopackUpdateService.ParseVersion(informational));

    [Theory]
    [InlineData("win-x64", UpdateChannels.Stable, "win-x64-stable")]
    [InlineData("win-x64", UpdateChannels.Beta, "win-x64-beta")]
    [InlineData("win-x64", UpdateChannels.Nightly, "win-x64-nightly")]
    [InlineData("linux-x64", UpdateChannels.Stable, "linux-x64-stable")]
    [InlineData("osx-arm64", UpdateChannels.Beta, "osx-arm64-beta")]
    public void FeedName_IsTheNameTheReleaseWorkflowPublishesUnder(string rid, string channel, string expected) =>
        Assert.Equal(expected, UpdateChannels.FeedName(rid, channel));

    [Theory]
    [InlineData("STABLE", "win-x64-stable")]
    [InlineData("garbage", "win-x64-stable")]
    [InlineData("Beta", "win-x64-beta")]
    public void FeedName_NormalizesTheChannelFirst(string channel, string expected) =>
        Assert.Equal(expected, UpdateChannels.FeedName("win-x64", channel));

    [Theory]
    [InlineData("win-x64-stable", UpdateChannels.Stable)]
    [InlineData("osx-arm64-nightly", UpdateChannels.Nightly)]
    [InlineData("linux-x64-beta", UpdateChannels.Beta)]
    [InlineData("WIN-X64-NIGHTLY", UpdateChannels.Nightly)]
    [InlineData("nightly", UpdateChannels.Nightly)]
    [InlineData("  win-x64-stable  ", UpdateChannels.Stable)]
    public void ChannelFromFeedName_ReadsTheTokenOutOfAFeedName(string feedName, string expected) =>
        Assert.Equal(expected, UpdateChannels.ChannelFromFeedName(feedName));

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("win-x64-")]
    [InlineData("win-x64-experimental")]
    [InlineData("win-x64-notnightly")]
    [InlineData("stable-ish")]
    public void ChannelFromFeedName_AnswersNothingForAnythingElse(string? feedName) =>
        Assert.Null(UpdateChannels.ChannelFromFeedName(feedName));

    [Theory]
    [InlineData("win-x64")]
    [InlineData("osx-arm64")]
    [InlineData("linux-x64")]
    public void FeedNameAndChannelFromFeedNameRoundTrip(string rid)
    {
        foreach (var channel in UpdateChannels.All)
            Assert.Equal(channel, UpdateChannels.ChannelFromFeedName(UpdateChannels.FeedName(rid, channel)));
    }
}
