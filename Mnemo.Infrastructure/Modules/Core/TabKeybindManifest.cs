namespace Mnemo.Infrastructure.Modules.Core;

/// <summary>The title bar tab chords. Back and forward skip text fields, and next and previous are Ctrl on every platform.</summary>
internal static class TabKeybindManifest
{
    public readonly record struct TabAction(
        string ActionId,
        string Gesture,
        bool AllowedDuringTextCapture,
        bool HasDescription = true);

    public static readonly TabAction[] Actions =
    [
        new("tabs.new", "Primary+T", true),
        new("tabs.close", "Primary+W", true),
        new("tabs.reopen", "Primary+Shift+T", true),
        new("tabs.next", "Ctrl+Tab", true),
        new("tabs.previous", "Ctrl+Shift+Tab", true),
        new("tabs.back", "Alt+Left", false),
        new("tabs.forward", "Alt+Right", false),
        new("tabs.jump-1", "Primary+D1", true, false),
        new("tabs.jump-2", "Primary+D2", true, false),
        new("tabs.jump-3", "Primary+D3", true, false),
        new("tabs.jump-4", "Primary+D4", true, false),
        new("tabs.jump-5", "Primary+D5", true, false),
        new("tabs.jump-6", "Primary+D6", true, false),
        new("tabs.jump-7", "Primary+D7", true, false),
        new("tabs.jump-8", "Primary+D8", true, false),
        new("tabs.jump-last", "Primary+D9", true),
    ];
}
