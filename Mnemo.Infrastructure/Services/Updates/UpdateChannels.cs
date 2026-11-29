using System;
using NuGet.Versioning;

namespace Mnemo.Infrastructure.Services.Updates;

/// <summary>Alpha and nightly builds go to Nightly and beta and rc builds to Beta. Each channel also offers the builds of every calmer channel.</summary>
public static class UpdateChannels
{
    public const string Stable = "stable";
    public const string Beta = "beta";
    public const string Nightly = "nightly";

    /// <summary>Every channel ordered from calmest to most experimental.</summary>
    public static readonly string[] All = [Stable, Beta, Nightly];

    /// <summary>Anything unrecognised follows Stable so a bad setting cannot opt someone into prerelease updates.</summary>
    public static string Normalize(string? channel)
    {
        if (string.IsNullOrWhiteSpace(channel))
            return Stable;

        var trimmed = channel.Trim();
        foreach (var known in All)
        {
            if (string.Equals(trimmed, known, StringComparison.OrdinalIgnoreCase))
                return known;
        }

        return Stable;
    }

    /// <summary>The runtime identifier is needed because all platforms share one release. The release workflow builds the same string.</summary>
    public static string FeedName(string runtimeIdentifier, string channel) =>
        $"{runtimeIdentifier}-{Normalize(channel)}";

    /// <summary>Matches the full final segment so unknown feeds cannot become channel choices.</summary>
    public static string? ChannelFromFeedName(string? feedName)
    {
        if (string.IsNullOrWhiteSpace(feedName))
            return null;

        var trimmed = feedName.Trim();
        var lastDash = trimmed.LastIndexOf('-');
        var token = lastDash < 0 ? trimmed : trimmed[(lastDash + 1)..];

        foreach (var known in All)
        {
            if (string.Equals(token, known, StringComparison.OrdinalIgnoreCase))
                return known;
        }

        return null;
    }

    public static int Rank(string channel) => Normalize(channel) switch
    {
        Beta => 1,
        Nightly => 2,
        _ => 0,
    };

    public static string ForVersion(SemanticVersion version)
    {
        if (version is null || !version.IsPrerelease)
            return Stable;

        var label = version.ReleaseLabels is null ? null : FirstLabel(version);
        if (string.IsNullOrEmpty(label))
            return Beta;

        if (label.StartsWith("nightly", StringComparison.OrdinalIgnoreCase)
            || label.StartsWith("alpha", StringComparison.OrdinalIgnoreCase)
            || label.StartsWith("dev", StringComparison.OrdinalIgnoreCase))
            return Nightly;

        // An unknown label falls back to Beta so it stays out of Stable.
        return Beta;
    }

    private static string? FirstLabel(SemanticVersion version)
    {
        foreach (var label in version.ReleaseLabels)
            return label;

        return null;
    }

    public static bool Offers(string selected, string released) => Rank(selected) >= Rank(released);

    /// <summary>Downgrades stay disabled because an older build cannot safely read a newer database.</summary>
    public static bool IsAwaitingCatchUp(string selected, SemanticVersion? current, bool nothingNewerFound)
    {
        if (current is null)
            return false;

        var running = ForVersion(current);
        if (Rank(running) > Rank(selected))
            return true;

        return nothingNewerFound && !FeedCarries(selected, running);
    }

    /// <summary>The release workflow puts a finished release on Beta too and crosses no other tracks.</summary>
    public static bool FeedCarries(string feed, string released)
    {
        feed = Normalize(feed);
        return feed == released || (feed == Beta && released == Stable);
    }
}
