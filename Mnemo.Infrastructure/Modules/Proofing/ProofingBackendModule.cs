using System;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Proofing;

namespace Mnemo.Infrastructure.Modules.Proofing;

public sealed class ProofingBackendModule : IModule
{
    public void ConfigureServices(IServiceRegistrar services)
    {
        services.AddSingleton<ProofingDictionaryCatalog>();
        services.AddSingleton<IProofingEngine, HunspellProofingEngine>();
        if (OperatingSystem.IsWindows())
            services.AddSingleton<IProofingEngine, WindowsSpellCheckerEngine>();
        else if (OperatingSystem.IsMacOS())
            services.AddSingleton<IProofingEngine, MacSpellCheckerEngine>();

        services.AddSingleton<IProofingEngineRegistry, ProofingEngineRegistry>();
        services.AddSingleton<IPersonalDictionaryService, PersonalDictionaryService>();
        services.AddSingleton<INoteIgnoreService, NoteIgnoreService>();
        services.AddSingleton<INoteLanguageService, NoteLanguageService>();
        services.AddSingleton<IProofingService, ProofingService>();
        services.AddSingleton<IProofingDictionaryManager, ProofingDictionaryManager>();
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
