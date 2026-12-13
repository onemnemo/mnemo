using System;
using Mnemo.Core.Models.Keybinds;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Keybinds;

namespace Mnemo.Infrastructure.Modules.Core;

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

        // The notes editor uses the same chord for subscript. This one therefore yields while typing.
        registry.Register(new KeybindActionDefinition
        {
            ActionId = "global.settings",
            Namespace = "global",
            Scope = KeybindScope.Global,
            Module = "core",
            DisplayLabelKey = "global.settings",
            DisplayDescriptionKey = "global.settings.description",
            DisplayCategoryKey = "category.general",
            Bindings =
            [
                new KeybindBindingEntry
                {
                    Kind = KeybindBindingKind.Chord,
                    Chord = CanonicalKeyGestureCodec.ParseChord("Primary+OemComma")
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
