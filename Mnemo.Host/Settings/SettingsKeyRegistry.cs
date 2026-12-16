using System.Collections.Generic;
using System.Diagnostics.CodeAnalysis;
using System.Linq;

namespace Mnemo.Host.Settings;

public enum SettingValueKind
{
    Boolean,
    Text,
    StringList,
}

public sealed record SettingKeyDescriptor(string Key, SettingValueKind Kind, bool WriteOnly = false);

// Settings share a table with mindmaps and the overview so an unrestricted endpoint would expose them.
public static class SettingsKeyRegistry
{
    // Language and theme are absent since they need side effects beyond the write.
    private static readonly SettingKeyDescriptor[] Descriptors =
    [
        new("User.DisplayName", SettingValueKind.Text),
        new("User.ProfilePicture", SettingValueKind.Text),
        new("User.ProfileColour", SettingValueKind.Text),

        new("Appearance.Accent", SettingValueKind.Text),
        new("Appearance.Logo", SettingValueKind.Text),
        new("Appearance.EdgeReveal", SettingValueKind.Boolean),

        new("App.LaunchAtStartup", SettingValueKind.Boolean),
        // Holds a route key or "last" to resume the window where it closed.
        new("App.OpenTo", SettingValueKind.Text),
        new("App.ConfirmExit", SettingValueKind.Boolean),
        new("App.EnableToasts", SettingValueKind.Boolean),
        new("App.EnableGamification", SettingValueKind.Boolean),
        // Stored as text because absent must mean follow the OS. A boolean cannot express that.
        new("App.ReduceMotion", SettingValueKind.Text),
        new("App.DeveloperMode", SettingValueKind.Boolean),
        new("App.DeveloperModeGateUnlocked", SettingValueKind.Boolean),
        new("App.PerformanceDiagnostics", SettingValueKind.Boolean),
        // Stores the exact running version so the next beta asks again.
        new("App.BetaNoticeSeenVersion", SettingValueKind.Text),
        // Stored as the base version with no prerelease tag or build metadata.
        new("App.WhatsNewSeenVersion", SettingValueKind.Text),

        new("Editor.AutoSave", SettingValueKind.Boolean),
        new("Editor.SlashPreviews", SettingValueKind.Boolean),
        // Stores the translated label because the desktop database already does.
        new("Editor.Width", SettingValueKind.Text),
        // A stable id unlike the label Editor.Width stores.
        new("Editor.EquationAlign", SettingValueKind.Text),

        new("Notes.TagColours", SettingValueKind.Text),
        new("Notes.HeightCache", SettingValueKind.Boolean),
        new("Notes.Windowing", SettingValueKind.Text),

        // Proofing.Language stays exposed because a downgrade to an older build still reads it.
        new("Proofing.Enabled", SettingValueKind.Boolean),
        new("Proofing.Language", SettingValueKind.Text),
        new("Proofing.Languages", SettingValueKind.StringList),

        new("Markdown.BlockSpacing", SettingValueKind.Text),
        new("Markdown.LineHeight", SettingValueKind.Text),
        new("Markdown.LetterSpacing", SettingValueKind.Text),
        new("Markdown.FontSize", SettingValueKind.Text),
        new("Markdown.CodeFontSize", SettingValueKind.Text),
        new("Markdown.MathFontSize", SettingValueKind.Text),
        new("Markdown.RenderMath", SettingValueKind.Boolean),

        // Grid settings are absent since nothing reads or writes them now.
        new("Mindmap.MinimapVisibility", SettingValueKind.Text),
        // Remembered per person rather than per map.
        new("Mindmap.ToolbarEdge", SettingValueKind.Text),
        new("Mindmap.ToolNodeStyle", SettingValueKind.Text),
        new("Mindmap.ToolConnector", SettingValueKind.Text),

        // Copies onto every scheduling profile when written.
        new("Flashcards.DayStartHour", SettingValueKind.Text),

        // Numbers are stored as text like the other numeric rows.
        new("Flashcards.SharedLimit.Enabled", SettingValueKind.Boolean),
        new("Flashcards.SharedLimit.NewPerDay", SettingValueKind.Text),
        new("Flashcards.SharedLimit.ReviewsPerDay", SettingValueKind.Text),

        new("Updates.AutoCheck", SettingValueKind.Boolean),
        new("Updates.ShowWhatsNew", SettingValueKind.Boolean),
        // Read on each check so the switch needs no side effect.
        new("Updates.Channel", SettingValueKind.Text),

        new(ProfileSetup.OnboardingCompletedKey, SettingValueKind.Boolean),
    ];

    private static readonly Dictionary<string, SettingKeyDescriptor> ByKey =
        Descriptors.ToDictionary(d => d.Key, StringComparer.Ordinal);

    public static IReadOnlyList<SettingKeyDescriptor> All => Descriptors;

    public static bool TryGet(string key, [NotNullWhen(true)] out SettingKeyDescriptor? descriptor) =>
        ByKey.TryGetValue(key, out descriptor);
}
