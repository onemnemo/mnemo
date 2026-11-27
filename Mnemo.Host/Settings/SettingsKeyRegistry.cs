using System.Collections.Generic;
using System.Diagnostics.CodeAnalysis;
using System.Linq;

namespace Mnemo.Host.Settings;

/// <summary>How a setting is stored, and therefore what JSON the SPA may write for it.</summary>
public enum SettingValueKind
{
    /// <summary>Persisted as a real JSON boolean so the desktop's <c>GetAsync&lt;bool&gt;</c> reads it back.</summary>
    Boolean,

    /// <summary>Persisted as a JSON string. Dropdown, slider and free-text rows all land here.</summary>
    Text,

    /// <summary>
    /// Persisted as a JSON array of strings, read back as <c>string[]</c>. For a row whose value is
    /// an ordered set rather than one choice.
    /// </summary>
    StringList,
}

/// <summary>One settings key the SPA is allowed to touch.</summary>
/// <param name="Key">The storage key, identical to the one the desktop reads and writes.</param>
/// <param name="Kind">The stored value shape; a write of the wrong JSON kind is rejected.</param>
/// <param name="WriteOnly">
/// True for secrets: the value is never returned, only whether one is set.
/// </param>
public sealed record SettingKeyDescriptor(string Key, SettingValueKind Kind, bool WriteOnly = false);

/// <summary>
/// The allowlist behind the generic settings key/value endpoints.
/// <para>
/// Settings share one storage table with mindmap documents and the
/// overview layout, so an unrestricted key/value API would expose all of it. This
/// registry is the boundary: only these keys are readable or writable over HTTP.
/// </para>
/// <para>
/// Declaring each key's value kind also makes writes deterministic. The SPA holds the
/// presentation schema (labels, options, defaults); duplicating just the kind here
/// turns a client-side type slip into a 400 instead of a silently unreadable value:
/// the desktop's typed <c>GetAsync&lt;T&gt;</c> falls back to its default when the
/// stored JSON has the wrong shape, which would look like the setting resetting itself.
/// </para>
/// </summary>
public static class SettingsKeyRegistry
{
    // App.Language and the theme are deliberately absent: both need a side effect
    // beyond the write (switching the active culture, applying the theme), so they
    // keep their dedicated endpoints in SettingsEndpoints.
    private static readonly SettingKeyDescriptor[] Descriptors =
    [
        new("User.DisplayName", SettingValueKind.Text),
        new("User.ProfilePicture", SettingValueKind.Text),
        new("User.ProfileColour", SettingValueKind.Text),

        new("Appearance.Accent", SettingValueKind.Text),
        new("Appearance.Logo", SettingValueKind.Text),
        new("Appearance.EdgeReveal", SettingValueKind.Boolean),

        new("App.LaunchAtStartup", SettingValueKind.Boolean),
        // Which route a launch lands on: a route key, or "last" to resume where the
        // window was closed. The SPA owns the route names, so this stores whatever it
        // sends and an unknown one falls back to the default page there.
        new("App.OpenTo", SettingValueKind.Text),
        new("App.ConfirmExit", SettingValueKind.Boolean),
        new("App.EnableToasts", SettingValueKind.Boolean),
        new("App.EnableGamification", SettingValueKind.Boolean),
        // Tri-state, stored as text: "full", "reduced", or absent meaning follow the OS.
        // A boolean cannot express the third, and defaulting an absent value to false
        // would override prefers-reduced-motion for everyone who never opened Settings.
        new("App.ReduceMotion", SettingValueKind.Text),
        new("App.DeveloperMode", SettingValueKind.Boolean),
        new("App.DeveloperModeGateUnlocked", SettingValueKind.Boolean),
        new("App.PerformanceDiagnostics", SettingValueKind.Boolean),
        // The beta build whose first-launch notice has been answered, as the exact running
        // version: the next beta asks once more, and relaunching the same one does not.
        new("App.BetaNoticeSeenVersion", SettingValueKind.Text),
        // The release whose what's new dialog has been closed, as its base version without any
        // prerelease tag or build metadata.
        new("App.WhatsNewSeenVersion", SettingValueKind.Text),

        new("Editor.AutoSave", SettingValueKind.Boolean),
        // Editor.Width and Markdown.BlockSpacing store the *translated* option label,
        // not a stable id. That is how the desktop persists step-slider and some
        // dropdown rows, and it still reads the same database during the port, so the
        // quirk is preserved rather than corrected here.
        new("Editor.Width", SettingValueKind.Text),
        // A stable id, "centre" or "left", unlike the translated label Editor.Width stores.
        new("Editor.EquationAlign", SettingValueKind.Text),

        // A JSON object of tag name to colour hue, held as one string.
        new("Notes.TagColours", SettingValueKind.Text),

        // Both language keys are validated on write against the dictionaries this build carries; a
        // tag nothing can check is a 400. The languages actually used are still resolved by the
        // proofing status endpoint, which falls back when nothing is stored. Proofing.Language is
        // the older single choice: nothing writes it any more, and it stays exposed because a
        // downgrade to an older build still reads it.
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

        // Mindmap.GridType, Mindmap.GridSize, Mindmap.GridDotSize and Mindmap.GridOpacity are
        // deliberately absent, not forgotten: they are real settings, backed by the same
        // persisted store as everything else here. Nothing reads or writes them any more: the
        // SPA's schema never grew controls for them, and the desktop app that once had a
        // settings page for them is gone. This comment is the only remaining record that the
        // four keys exist, so keep it even if this file does not otherwise change.
        new("Mindmap.MinimapVisibility", SettingValueKind.Text),
        // The editor's toolbar remembers itself per person rather than per map: the edge it is
        // docked to, the node style the node tool plants, and the connector the connect tool draws.
        new("Mindmap.ToolbarEdge", SettingValueKind.Text),
        new("Mindmap.ToolNodeStyle", SettingValueKind.Text),
        new("Mindmap.ToolConnector", SettingValueKind.Text),

        // The hour a study day rolls over at, as "0" to "23". Written through the generic endpoint,
        // which also copies it onto every scheduling profile.
        new("Flashcards.DayStartHour", SettingValueKind.Text),

        // The optional limit across all decks. The two numbers are stored as text, like the other numeric rows.
        new("Flashcards.SharedLimit.Enabled", SettingValueKind.Boolean),
        new("Flashcards.SharedLimit.NewPerDay", SettingValueKind.Text),
        new("Flashcards.SharedLimit.ReviewsPerDay", SettingValueKind.Text),

        new("Updates.AutoCheck", SettingValueKind.Boolean),
        new("Updates.ShowWhatsNew", SettingValueKind.Boolean),
        // The update track, as one of UpdateChannels' names. Written through the generic
        // endpoint like any dropdown: the update service reads the setting on each check
        // rather than caching it, so the switch needs no side effect of its own.
        new("Updates.Channel", SettingValueKind.Text),

        new(ProfileSetup.OnboardingCompletedKey, SettingValueKind.Boolean),
    ];

    private static readonly Dictionary<string, SettingKeyDescriptor> ByKey =
        Descriptors.ToDictionary(d => d.Key, StringComparer.Ordinal);

    /// <summary>Every key the SPA may read or write, in declaration order.</summary>
    public static IReadOnlyList<SettingKeyDescriptor> All => Descriptors;

    /// <summary>Resolves a key to its descriptor, or false when the key is not exposed.</summary>
    public static bool TryGet(string key, [NotNullWhen(true)] out SettingKeyDescriptor? descriptor) =>
        ByKey.TryGetValue(key, out descriptor);
}
