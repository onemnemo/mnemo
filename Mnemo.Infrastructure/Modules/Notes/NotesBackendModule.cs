using System;
using Mnemo.Core.Models.Keybinds;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Keybinds;
using Mnemo.Core.Services.Search;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Notes;
using Mnemo.Infrastructure.Services.Search;

namespace Mnemo.Infrastructure.Modules.Notes;

public sealed class NotesBackendModule : IModule
{
    public void ConfigureServices(IServiceRegistrar services)
    {
        services.AddSingleton<INoteTextIndex, NoteTextIndex>();
        services.AddSingleton<ISearchProvider, NotesSearchProvider>();
    }

    public void RegisterTranslationSources(ITranslationSourceRegistry registry)
    {
        var assembly = typeof(NotesBackendModule).Assembly;
        registry.Add(new EmbeddedJsonTranslationSource(assembly, "Mnemo.Infrastructure.Modules.Notes.Translations"));
    }

    public void RegisterSidebarItems(ISidebarService sidebarService)
    {
        sidebarService.RegisterItem("Notes", "notes", "avares://Mnemo.UI/Icons/Sidebar/notes.svg", "Modules", 1, 10);
    }

    public void RegisterWidgets(IWidgetRegistry registry, IServiceProvider services)
    {
    }

    public void RegisterKeybindManifest(IKeybindManifestRegistry registry)
    {
        registry.Register(new KeybindActionDefinition
        {
            ActionId = "editor.reset-view",
            Namespace = "editor",
            Scope = KeybindScope.Local,
            Module = "editor",
            DisplayLabelKey = "editor.reset-view",
            DisplayDescriptionKey = "editor.reset-view.description",
            DisplayCategoryKey = "category.view",
            Bindings =
            [
                new KeybindBindingEntry
                {
                    Kind = KeybindBindingKind.Chord,
                    Chord = CanonicalKeyGestureCodec.ParseChord("Primary+D0")
                }
            ]
        });

        // The editor matches this chord directly so save still works if the catalog fails to load.
        registry.Register(new KeybindActionDefinition
        {
            ActionId = "editor.save",
            Namespace = "editor",
            Scope = KeybindScope.Local,
            Module = "editor",
            DisplayLabelKey = "editor.save",
            DisplayDescriptionKey = "editor.save.description",
            DisplayCategoryKey = "category.file",
            Bindings =
            [
                new KeybindBindingEntry
                {
                    Kind = KeybindBindingKind.Chord,
                    Chord = CanonicalKeyGestureCodec.ParseChord("Primary+S")
                }
            ]
        });

        // The editor also uses this chord for a line break outside a to-do.
        registry.Register(new KeybindActionDefinition
        {
            ActionId = "editor.checklist.toggle",
            Namespace = "editor",
            Scope = KeybindScope.Local,
            Module = "editor",
            DisplayLabelKey = "editor.checklist.toggle",
            DisplayDescriptionKey = "editor.checklist.toggle.description",
            DisplayCategoryKey = "category.formatting",
            Bindings =
            [
                new KeybindBindingEntry
                {
                    Kind = KeybindBindingKind.Chord,
                    Chord = CanonicalKeyGestureCodec.ParseChord("Primary+Enter")
                }
            ]
        });
    }
}
