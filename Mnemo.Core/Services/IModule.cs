using System;

namespace Mnemo.Core.Services;

public interface IModule
{
    void ConfigureServices(IServiceRegistrar services);
    /// <summary>Called before the service provider is built.</summary>
    void RegisterTranslationSources(ITranslationSourceRegistry registry);
    void RegisterSidebarItems(ISidebarService sidebarService);
    void RegisterWidgets(IWidgetRegistry registry, IServiceProvider services);

    /// <summary>Called during bootstrap before the service provider is built.</summary>
    void RegisterKeybindManifest(IKeybindManifestRegistry registry) { }
}

