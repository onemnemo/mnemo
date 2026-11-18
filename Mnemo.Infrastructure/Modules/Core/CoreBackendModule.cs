using System;
using Mnemo.Core.Models.Keybinds;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Keybinds;

namespace Mnemo.Infrastructure.Modules.Core;

/// <summary>
/// The application-wide registrations that belong to no single feature: the global chords and
/// the editor chord catalog. The
/// shell's own view models are registered by the Avalonia half of this module.
/// </summary>
public sealed class CoreBackendModule : IModule
{
    public void ConfigureServices(IServiceRegistrar services)
    {
    }

    public void RegisterTranslationSources(ITranslationSourceRegistry registry)
    {
    }

    public void RegisterSidebarItems(ISidebarService sidebarService)
    {
    }

    public void RegisterWidgets(IWidgetRegistry registry, IServiceProvider services)
    {
    }

    public void RegisterKeybindManifest(IKeybindManifestRegistry registry)
    {
        registry.Register(new KeybindActionDefinition
        {
            ActionId = "global.search",
            Namespace = "global",
            Scope = KeybindScope.Global,
            Module = "core",
            DisplayLabelKey = "global.search",
            DisplayDescriptionKey = "global.search.description",
            DisplayCategoryKey = "category.general",
            AllowedDuringTextCapture = true,
            ToggleOnRepeat = true,
            Bindings =
            [
                new KeybindBindingEntry
                {
                    Kind = KeybindBindingKind.Chord,
                    Chord = CanonicalKeyGestureCodec.ParseChord("Primary+K")
                }
            ]
        });

        registry.Register(new KeybindActionDefinition
        {
            ActionId = "global.commands",
            Namespace = "global",
            Scope = KeybindScope.Global,
            Module = "core",
            DisplayLabelKey = "global.commands",
            DisplayDescriptionKey = "global.commands.description",
            DisplayCategoryKey = "category.general",
            AllowedDuringTextCapture = true,
            ToggleOnRepeat = true,
            Bindings =
            [
                new KeybindBindingEntry
                {
                    Kind = KeybindBindingKind.Chord,
                    Chord = CanonicalKeyGestureCodec.ParseChord("Primary+Shift+P")
                }
            ]
        });

        registry.Register(new KeybindActionDefinition
        {
            ActionId = "global.quick-actions",
            Namespace = "global",
            Scope = KeybindScope.Global,
            Module = "core",
            DisplayLabelKey = "global.quick-actions",
            DisplayDescriptionKey = "global.quick-actions.description",
            DisplayCategoryKey = "category.general",
            ToggleOnRepeat = true,
            Bindings =
            [
                new KeybindBindingEntry
                {
                    Kind = KeybindBindingKind.Chord,
                    Chord = CanonicalKeyGestureCodec.ParseChord("Alt+Shift+Q")
                }
            ]
        });

        foreach (var tab in TabKeybindManifest.Actions)
        {
            registry.Register(new KeybindActionDefinition
            {
                ActionId = tab.ActionId,
                Namespace = "global",
                Scope = KeybindScope.Global,
                Module = "core",
                DisplayLabelKey = tab.ActionId,
                DisplayDescriptionKey = tab.HasDescription ? tab.ActionId + ".description" : null,
                DisplayCategoryKey = "category.tabs",
                AllowedDuringTextCapture = tab.AllowedDuringTextCapture,
                Bindings =
                [
                    new KeybindBindingEntry
                    {
                        Kind = KeybindBindingKind.Chord,
                        Chord = CanonicalKeyGestureCodec.ParseChord(tab.Gesture)
                    }
                ]
            });
        }

        foreach (var chord in EditorKeybindManifest.Chords)
        {
            registry.Register(new KeybindActionDefinition
            {
                ActionId = chord.ActionId,
                Namespace = EditorKeybindManifest.Namespace,
                Scope = KeybindScope.Local,
                Module = "editor",
                DisplayLabelKey = chord.ActionId,
                DisplayDescriptionKey = chord.DescriptionKey,
                DisplayCategoryKey = chord.DisplayCategoryKey,
                Bindings =
                [
                    new KeybindBindingEntry
                    {
                        Kind = KeybindBindingKind.Chord,
                        Chord = CanonicalKeyGestureCodec.ParseChord(chord.Gesture)
                    }
                ]
            });
        }
    }
}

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

/// <summary>Local rich-text editor chords (namespace <c>editor</c> for notes/flashcards routes).</summary>
internal static class EditorKeybindManifest
{
    public const string Namespace = "editor";

    public readonly record struct ChordEntry(
        string ActionId,
        string Gesture,
        string? DescriptionKey,
        string DisplayCategoryKey = "category.formatting");

    public static readonly ChordEntry[] Chords =
    [
        new("editor.bold", "Primary+B", null),
        new("editor.italic", "Primary+I", null),
        new("editor.underline", "Primary+U", null),
        new("editor.strikethrough", "Primary+Shift+S", null),
        new("editor.highlight", "Primary+Shift+H", null),
        // No desktop chord to match; the web editor gives inline code the one the
        // editors people arrive from use, and it is listed here so it can be moved.
        new("editor.code", "Primary+E", null),
        new("editor.link", "Primary+Shift+L", null),
        new("editor.equation", "Primary+Shift+E", null),
        new("editor.symbols.picker", "Primary+Shift+D8", "editor.symbols.picker.description"),
        new("editor.subscript", "Primary+OemComma", null),
        new("editor.superscript", "Primary+OemPeriod", null),
        new("editor.clearMarks", "Primary+OemPipe", null),
        new("editor.clipboard.copy", "Primary+C", "editor.clipboard.copy.description", "category.clipboard"),
        new("editor.clipboard.cut", "Primary+X", "editor.clipboard.cut.description", "category.clipboard"),
        new("editor.clipboard.paste", "Primary+V", "editor.clipboard.paste.description", "category.clipboard"),
        new("editor.block.select", "Escape", "editor.block.select.description", "category.blocks"),
        new("editor.block.extendUp", "Shift+Up", "editor.block.extendUp.description", "category.blocks"),
        new("editor.block.extendDown", "Shift+Down", "editor.block.extendDown.description", "category.blocks"),
        new("editor.block.moveUp", "Primary+Shift+Up", "editor.block.moveUp.description", "category.blocks"),
        new("editor.block.moveDown", "Primary+Shift+Down", "editor.block.moveDown.description", "category.blocks"),
        new("editor.block.duplicate", "Primary+D", "editor.block.duplicate.description", "category.blocks"),
    ];
}
