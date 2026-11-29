using System;
using System.Linq;
using Mnemo.Core.Models.Keybinds;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Keybinds;
using Mnemo.Core.Services.Search;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Mindmap;
using Mnemo.Infrastructure.Services.Mindmap.Layout;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;
using Mnemo.Infrastructure.Services.Mindmap.Style;
using Mnemo.Infrastructure.Services.Search;

namespace Mnemo.Infrastructure.Modules.Mindmap;

public sealed class MindmapBackendModule : IModule
{
    public void ConfigureServices(IServiceRegistrar services)
    {
        services.AddSingleton<IMindmapStore, MindmapStore>();
        services.AddSingleton<IMindmapService, MindmapDocumentService>();
        services.AddSingleton<ISearchProvider, MindmapSearchProvider>();

        services.AddSingleton<IMindmapLayoutProvider, BalancedLayoutProvider>();
        services.AddSingleton<IMindmapLayoutProvider, TreeRightLayoutProvider>();
        services.AddSingleton<IMindmapLayoutProvider, TreeDownLayoutProvider>();
        services.AddSingleton<IMindmapLayoutProvider, RadialLayoutProvider>();
        services.AddSingleton<IMindmapLayoutProvider, TimelineLayoutProvider>();
        services.AddSingleton<IMindmapLayoutProvider, FreeLayoutProvider>();
        services.AddSingleton<IMindmapLayoutService, MindmapLayoutService>();

        services.AddSingleton<IMindmapStyleResolver, MindmapStyleResolver>();
        services.AddSingleton<IMindmapStyleTemplateProvider, MindmapStyleTemplateProvider>();
    }

    public void RegisterTranslationSources(ITranslationSourceRegistry registry)
    {
        var assembly = typeof(MindmapBackendModule).Assembly;
        registry.Add(new EmbeddedJsonTranslationSource(assembly, "Mnemo.Infrastructure.Modules.Mindmap.Translations"));
    }

    public void RegisterSidebarItems(ISidebarService sidebarService)
    {
        sidebarService.RegisterItem("Mindmap", "mindmap", "avares://Mnemo.UI/Icons/Sidebar/mindmap.svg", "Modules", 1, 50, childRoutes: ["mindmap-detail"]);
    }

    public void RegisterWidgets(IWidgetRegistry registry, IServiceProvider services)
    {
    }

    public void RegisterKeybindManifest(IKeybindManifestRegistry registry)
    {
        foreach (var def in MindmapKeybindManifest.Definitions)
            registry.Register(def);
    }
}

internal static class MindmapKeybindManifest
{
    public const string Namespace = "mindmap";

    public static readonly KeybindActionDefinition[] Definitions =
    [
        Chords("mindmap.recenter", "Primary+D0", "Primary+NumPad0"),
        Chords("mindmap.zoom-in", "Primary+OemPlus", "Primary+Add"),
        Chords("mindmap.zoom-out", "Primary+OemMinus", "Primary+Subtract"),
        Chords("mindmap.undo", "Primary+Z"),
        Chords("mindmap.redo", "Primary+Y", "Primary+Shift+Z"),
        Chords("mindmap.find", "Primary+F"),
        Chords("mindmap.clear-selection", "Escape"),
        Chords("mindmap.delete-selection", "Delete", "Back"),
        Chords("mindmap.select-all", "Primary+A"),
        Chords("mindmap.copy", "Primary+C"),
        Chords("mindmap.cut", "Primary+X"),
        Chords("mindmap.paste", "Primary+V"),
        Chords("mindmap.duplicate", "Primary+D"),
        Chords("mindmap.add-child", "Tab"),
        Chords("mindmap.enter", "Return", "Enter"),
        // Only nodes with a grandparent can move because a move cannot make a node a new root.
        Chords("mindmap.outdent", "Shift+Tab"),
        Chords("mindmap.edit-edge-label", "F2"),
        Chords("mindmap.tool-select", "V"),
        Chords("mindmap.tool-lasso", "L"),
        Chords("mindmap.tool-pan", "H"),
        Chords("mindmap.connect", "C"),
        Chords("mindmap.new-node", "N"),
        Chords("mindmap.new-text", "T"),
        Chords("mindmap.new-frame", "F"),
        Chords("mindmap.shape-picker", "S"),
        Chords("mindmap.new-image", "I"),
        // A chord cannot be held down while the pointer picks a sector.
        Chords("mindmap.radial", "Q"),
        Chords("mindmap.focus-toolbar", "F6"),
    ];

    private static KeybindActionDefinition Chords(string actionId, params string[] gestures) =>
        new()
        {
            ActionId = actionId,
            Namespace = Namespace,
            Scope = KeybindScope.Local,
            Enabled = true,
            Module = "mindmap",
            DisplayLabelKey = actionId,
            DisplayCategoryKey = "category.mindmap",
            Bindings = gestures
                .Select(g => new KeybindBindingEntry
                {
                    Kind = KeybindBindingKind.Chord,
                    Chord = CanonicalKeyGestureCodec.ParseChord(g),
                })
                .ToArray(),
        };
}
