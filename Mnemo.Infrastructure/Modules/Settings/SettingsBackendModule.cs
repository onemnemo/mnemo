using System;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Modules.Settings;

/// <summary>
/// The settings module's place in the navigation.
/// </summary>
public sealed class SettingsBackendModule : IModule
{
    public void ConfigureServices(IServiceRegistrar services)
    {
    }

    public void RegisterTranslationSources(ITranslationSourceRegistry registry)
    {
    }

    public void RegisterSidebarItems(ISidebarService sidebarService)
    {
        sidebarService.RegisterItem("Settings", "settings", "avares://Mnemo.UI/Icons/Sidebar/settings.svg", "Ecosystem", 2, int.MaxValue);
    }

    public void RegisterWidgets(IWidgetRegistry registry, IServiceProvider services)
    {
    }
}
