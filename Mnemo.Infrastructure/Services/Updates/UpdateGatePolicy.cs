using System;

namespace Mnemo.Infrastructure.Services.Updates;

public static class UpdateGatePolicy
{
    public static readonly string[] AllowedRoutes = { "overview", "settings" };

    public static bool IsAllowedRoute(string? route)
    {
        if (string.IsNullOrEmpty(route))
            return false;
        foreach (var allowed in AllowedRoutes)
        {
            if (string.Equals(route, allowed, StringComparison.Ordinal))
                return true;
        }

        return false;
    }

    public static bool IsSnoozeActive(DateTime? snoozeUntilUtc, int? snoozeLaunchesRemaining)
    {
        if (!snoozeUntilUtc.HasValue)
            return false;

        if (snoozeLaunchesRemaining == null)
            return DateTime.UtcNow < snoozeUntilUtc.Value;

        return DateTime.UtcNow < snoozeUntilUtc.Value && snoozeLaunchesRemaining.Value > 0;
    }

    public static bool IsSkipped(string? skippedVersion, string updateVersion)
    {
        if (string.IsNullOrEmpty(skippedVersion))
            return false;
        return string.Equals(skippedVersion.Trim(), updateVersion.Trim(), StringComparison.OrdinalIgnoreCase);
    }

    public static bool IsOverPromptCap(int promptCount, int maxPrompts = 3) => promptCount >= maxPrompts;

    /// <summary>Anything that cannot be shown as current is declined. An offer stored without a channel is kept only when the feed lists its track.</summary>
    public static bool ShouldResumeOffer(
        string offerVersion,
        string? offerChannel,
        string? runningVersion,
        string selectedChannel)
    {
        var offered = VelopackUpdateService.ParseVersion(offerVersion);
        var running = VelopackUpdateService.ParseVersion(runningVersion);
        if (offered is null || running is null || offered.CompareTo(running) <= 0)
            return false;

        var selected = UpdateChannels.Normalize(selectedChannel);
        // Matched strictly because Normalize would read an unrecognised value as Stable.
        if (offerChannel is not null)
            return string.Equals(offerChannel.Trim(), selected, StringComparison.OrdinalIgnoreCase);

        return UpdateChannels.FeedCarries(selected, UpdateChannels.ForVersion(offered));
    }
}
