namespace Mnemo.Infrastructure.Services.Updates;

public static class UpdateSettingsKeys
{
    public const string AutoCheck = "Updates.AutoCheck";

    /// <summary>An absent value means Stable.</summary>
    public const string Channel = "Updates.Channel";
    public const string RemindAtUtc = "Updates.RemindAtUtc";
    public const string SnoozeLaunchesRemaining = "Updates.SnoozeLaunchesRemaining";
    public const string SkippedVersion = "Updates.SkippedVersion";
    public const string LastCheckedUtc = "Updates.LastCheckedUtc";
    public const string PromptCountByVersion = "Updates.PromptCountByVersion";

    /// <summary>Lets prompts resume while the network check is cooldown gated.</summary>
    public const string PendingOfferJson = "Updates.PendingOfferJson";

    /// <summary>Set immediately before in-app restart so the next launch can show a one-shot success toast.</summary>
    public const string PendingPostUpdateToastVersion = "Updates.PendingPostUpdateToastVersion";
}
