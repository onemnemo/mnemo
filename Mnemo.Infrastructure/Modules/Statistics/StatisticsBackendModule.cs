using System;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Modules.Statistics;

/// <summary>
/// Module shell for the statistics system. Has no UI surface of its own; widgets/data producers consume the manager directly via DI.
/// </summary>
public sealed class StatisticsBackendModule : IModule
{
    public void ConfigureServices(IServiceRegistrar services)
    {
        // No services of its own; the statistics manager is registered by the composition root.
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
}
