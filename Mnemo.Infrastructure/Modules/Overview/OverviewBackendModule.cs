using System;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Widgets;

namespace Mnemo.Infrastructure.Modules.Overview;

public sealed class OverviewBackendModule : IModule
{
    public void ConfigureServices(IServiceRegistrar services)
    {
    }

    public void RegisterTranslationSources(ITranslationSourceRegistry registry)
    {
        var assembly = typeof(OverviewBackendModule).Assembly;
        registry.Add(new EmbeddedJsonTranslationSource(assembly, "Mnemo.Infrastructure.Modules.Overview.Widgets.FlashcardStats.Translations"));
        registry.Add(new EmbeddedJsonTranslationSource(assembly, "Mnemo.Infrastructure.Modules.Overview.Widgets.FlashcardMemory.Translations"));
        registry.Add(new EmbeddedJsonTranslationSource(assembly, "Mnemo.Infrastructure.Modules.Overview.Widgets.RecentDecks.Translations"));
        registry.Add(new EmbeddedJsonTranslationSource(assembly, "Mnemo.Infrastructure.Modules.Overview.Widgets.StudyGoals.Translations"));
        registry.Add(new EmbeddedJsonTranslationSource(assembly, "Mnemo.Infrastructure.Modules.Overview.Widgets.RecentNotes.Translations"));
        registry.Add(new EmbeddedJsonTranslationSource(assembly, "Mnemo.Infrastructure.Modules.Overview.Widgets.UsageSummary.Translations"));
    }

    public void RegisterSidebarItems(ISidebarService sidebarService)
    {
        sidebarService.RegisterItem("Overview", "overview", "avares://Mnemo.UI/Icons/Sidebar/overview.svg", "MainHub", 0, 0);
    }

    public void RegisterWidgets(IWidgetRegistry registry, IServiceProvider services)
    {
        // The factory is optional because a shell that only serves manifests over HTTP does not register one.
        var viewModels = services.GetService<IWidgetViewModelFactory>();
        foreach (var manifest in OverviewWidgetManifests.All)
            registry.Register(new BuiltInWidgetDescriptor(manifest, viewModels));
    }
}
