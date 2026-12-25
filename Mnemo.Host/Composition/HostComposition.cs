using Mnemo.Core.Models.Notes;
using System.Reflection;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.History;
using Mnemo.Core.Identity;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Search;
using Mnemo.Sync;
using Mnemo.Host.Backup;
using Mnemo.Host.Events;
using Mnemo.Host.HeadlessShell;
using Mnemo.Host.I18n;
using Mnemo.Host.Lifecycle;
using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.History;
using Mnemo.Infrastructure.Modules.Core;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Generation;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Flashcards.Trash;
using Mnemo.Infrastructure.Services.Inbox;
using Mnemo.Infrastructure.Services.ImportExport;
using Mnemo.Infrastructure.Services.ImportExport.Adapters;
using Mnemo.Infrastructure.Services.Keybinds;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Mindmap;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;
using Mnemo.Infrastructure.Services.Mindmap.Trash;
using Mnemo.Infrastructure.Services.Notes;
using Mnemo.Infrastructure.Services.Notes.Pdf;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Notes.Trash;
using Mnemo.Infrastructure.Services.Packaging;
using Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;
using Mnemo.Infrastructure.Services.ProfileBackup;
using Mnemo.Infrastructure.Services.Search;
using Mnemo.Infrastructure.Services.Spellcheck;
using Mnemo.Infrastructure.Services.Statistics;
using Mnemo.Infrastructure.Services.Sync.Assets;
using Mnemo.Sync.Assets;
using Mnemo.Sync.Engine;
using Mnemo.Infrastructure.Services.Trash;
using Mnemo.Infrastructure.Services.Updates;
using Mnemo.Infrastructure.Services.Widgets;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Host.Composition;

public static class HostComposition
{
    public static IReadOnlyList<IModule> DiscoverModules(out IReadOnlyList<string> failures)
    {
        var modules = new List<IModule>();
        var errors = new List<string>();

        var assemblies = new HashSet<Assembly>();
        foreach (var assembly in AppDomain.CurrentDomain.GetAssemblies())
        {
            if (assembly.FullName?.StartsWith("Mnemo.", StringComparison.Ordinal) == true)
                assemblies.Add(assembly);
        }

        // The backend half of every module lives in Mnemo.Infrastructure. Load it directly.
        assemblies.Add(typeof(CoreBackendModule).Assembly);

        foreach (var assembly in assemblies)
        {
            Type[] exportedTypes;
            try
            {
                exportedTypes = assembly.GetExportedTypes();
            }
            catch (Exception ex)
            {
                errors.Add($"Could not enumerate types in {assembly.FullName}: {ex.Message}");
                continue;
            }

            foreach (var type in exportedTypes)
            {
                if (type.IsInterface || type.IsAbstract || !typeof(IModule).IsAssignableFrom(type))
                    continue;

                try
                {
                    modules.Add((IModule)Activator.CreateInstance(type)!);
                }
                catch (Exception ex)
                {
                    errors.Add($"Could not construct module {type.FullName}: {ex.Message}");
                }
            }
        }

        failures = errors;
        return modules;
    }

    /// <summary>UI side module hooks are not replayed here.</summary>
    public static void AddMnemoBackend(
        IServiceCollection services,
        IReadOnlyList<IModule> modules,
        ILoggerService? startupLogger = null,
        HostInstanceLock? instanceLock = null,
        bool devRun = false)
    {
        // 1. Core/Infrastructure services
        services.AddSingleton<IHistoryManager, HistoryManager>();
        if (startupLogger is null)
            services.AddSingleton<ILoggerService, LoggerService>();
        else
            services.AddSingleton(startupLogger);
        services.AddSingleton<IStorageProvider, SqliteStorageProvider>();
        services.AddSingleton<ISettingsService, SettingsService>();
        services.AddSingleton<IProfileBackupService, ProfileBackupService>();
        services.AddSingleton<IPerfDiagnostics, PerfDiagnosticsService>();
        services.AddSingleton<IUpdateService, VelopackUpdateService>();
        services.AddSingleton<IMarkdownProcessor, MarkdownProcessor>();
        // The browser owns rendering and clipboard work. These stay unbound.
        services.AddSingleton<INoteClipboardPayloadCodec, NoteClipboardPayloadCodec>();
        services.AddSingleton<SharedImageStore>();
        services.AddSingleton<IImageAssetService>(sp => sp.GetRequiredService<SharedImageStore>());
        services.AddSingleton<ImageSyncAssetStore>();
        services.AddSingleton<ISyncAssetStore>(sp => sp.GetRequiredService<ImageSyncAssetStore>());
        services.AddSingleton<SyncPendingAssets>();
        services.AddSingleton<ISyncPendingAssets>(sp => sp.GetRequiredService<SyncPendingAssets>());
        services.AddSingleton<SyncHints>();
        services.AddSingleton<ISyncChangeHints>(sp => sp.GetRequiredService<SyncHints>());
        Sync.SyncComposition.AddMnemoSync(services);
        services.AddSingleton<Databases.ISyncEnabled>(_ => new Databases.StoredSyncEnabled(new Mnemo.Sync.Setup.SyncConfigStore(Mnemo.Infrastructure.Common.MnemoAppPaths.GetSyncDirectory())));
        services.AddSingleton<IDatabaseImportPolicy, Databases.DatabaseImportPolicy>();
        services.AddSingleton<Databases.CsvImportRuns>();
        services.AddSingleton<ImageFileLocks>();
        services.AddSingleton<ISpellDictionaryCatalogService, SpellDictionaryCatalogService>();
        services.AddSingleton<IUserSpellbookService, UserSpellbookService>();
        services.AddSingleton<ISpellcheckService, HunspellSpellcheckService>();

        services.AddSingleton<InboxStore>();
        services.AddSingleton<IInboxService>(sp =>
        {
            var service = new InboxService(sp.GetRequiredService<InboxStore>());
            var events = sp.GetRequiredService<IAppEventPublisher>();
            service.Changed += () => events.Publish(new AppEvent("inbox-changed", null));
            return service;
        });

        services.AddSingleton<LibraryStore>();
        services.AddSingleton<ILibraryFolderService, LibraryFolderService>();
        services.AddSingleton<ILibraryMigrator, LibraryMigrator>();

        // The note commit store comes first because the services below depend on it.
        services.AddSingleton<NoteCommitStore>();
        services.AddSingleton<INoteCommitStore>(sp => sp.GetRequiredService<NoteCommitStore>());
        services.AddSingleton<INoteTrashStore>(sp => sp.GetRequiredService<NoteCommitStore>());
        services.AddSingleton<INoteBlockHeightStore>(sp => sp.GetRequiredService<NoteCommitStore>());
        services.AddSingleton<INoteSummaryStore>(sp => sp.GetRequiredService<NoteCommitStore>());
        services.AddSingleton<INoteSearchSource>(sp => sp.GetRequiredService<NoteCommitStore>());
        services.AddSingleton<SidGenerator>();
        services.AddSingleton<IDatabaseStore, DatabaseStore>();
        services.AddSingleton<INoteSidMigrator, NoteSidMigrator>();
        services.AddSingleton<INoteService, NoteService>();
        services.AddSingleton<INoteFolderService, NoteFolderService>();
        // The Typst binary and mitex package ship with the app. A compile needs no network.
        // Explicit factories keep optional constructor arguments at their intended values.
        services.AddSingleton(new TypstBinaryProvider());
        services.AddSingleton(sp => new TypstCompiler(sp.GetRequiredService<TypstBinaryProvider>()));
        services.AddSingleton<INotePdfImageLocator, Notes.NoteAssetImageLocator>();
        services.AddSingleton<INotePdfHeaderStore, NotePdfHeaderStore>();
        services.AddSingleton<INotePdfExportService>(sp => new TypstNotePdfExportService(
            sp.GetRequiredService<TypstCompiler>(),
            sp.GetRequiredService<INotePdfImageLocator>()));
        // The instance lock keeps the sweep from deleting files that another running instance can still restore by undo.
        if (instanceLock is null)
            services.AddSingleton(_ => Lifecycle.HostInstanceLock.Acquire());
        else
            services.AddSingleton(instanceLock);
        services.AddSingleton<Notes.NoteAssets>();
        services.AddSingleton<Mindmap.MindmapAssets>();
        services.AddSingleton<Assets.StartupAssetSweep>();
        services.AddSingleton<Assets.DuplicateImageFold>();

        services.AddSingleton<IFlashcardStore, FlashcardStore>();
        services.AddSingleton<IFolderRepository, FolderRepository>();
        services.AddSingleton<IPresetRepository, PresetRepository>();
        services.AddSingleton<IDeckRepository, DeckRepository>();
        services.AddSingleton<ICardRepository, CardRepository>();
        services.AddSingleton<ICardTypeRepository, CardTypeRepository>();
        services.AddSingleton<IFactRepository, FactRepository>();
        services.AddSingleton<IScheduleRepository, ScheduleRepository>();
        services.AddSingleton<IReviewRepository, ReviewRepository>();
        services.AddSingleton<ITestAttemptRepository, TestAttemptRepository>();
        services.AddSingleton<IDailyStatsRepository, DailyStatsRepository>();
        services.AddSingleton<IFlashcardStoreMigrator, FlashcardStoreMigrator>();
        services.AddSingleton<IFlashcardFactlessCardRepair, FlashcardFactlessCardRepair>();

        // Scheduling reads time through this so tests can drive day boundaries.
        services.AddSingleton(TimeProvider.System);
        services.AddSingleton<FlashcardClock>();

        services.AddSingleton<IFsrsScheduler, FsrsScheduler>();

        services.AddSingleton<FlashcardCardMaterializer>();

        services.AddSingleton<FlashcardSharedBudget>();
        services.AddSingleton<IFlashcardLibraryService, FlashcardLibraryService>();
        services.AddSingleton<IFlashcardCardService, FlashcardCardService>();
        services.AddSingleton<IFlashcardRescheduleService, FlashcardRescheduleService>();
        services.AddSingleton<IFlashcardFactService, FlashcardFactService>();
        services.AddSingleton<IFlashcardStudyService, FlashcardStudyService>();
        services.AddSingleton<IFlashcardReviewHistoryService, FlashcardReviewHistoryService>();
        services.AddSingleton<IFlashcardPresetService, FlashcardPresetService>();
        services.AddSingleton<IFlashcardOptimizerService, FlashcardOptimizerService>();
        services.AddSingleton<IFlashcardStatsService, FlashcardStatsService>();

        services.AddSingleton<IStudyDayService, StudyDayService>();

        // Holds live study sessions. They outlive any single request.
        services.AddSingleton<Flashcards.StudySessionRegistry>();
        services.AddHostedService<Flashcards.StudySessionFlush>();
        services.AddSingleton<IMnemoPackageService, MnemoPackageService>();
        services.AddSingleton<IMnemoPayloadHandler, NotesMnemoPayloadHandler>();
        services.AddSingleton<IMnemoPayloadHandler, SettingsMnemoPayloadHandler>();
        services.AddSingleton<IMnemoPayloadHandler, FlashcardsMnemoPayloadHandler>();
        services.AddSingleton<IMnemoPayloadHandler, MindmapsMnemoPayloadHandler>();
        services.AddSingleton<IMnemoPayloadHandler, ProofingMnemoPayloadHandler>();
        services.AddSingleton<IMnemoPayloadHandler, DatabasesMnemoPayloadHandler>();
        services.AddSingleton<IImportExportCoordinator, ImportExportCoordinator>();
        services.AddSingleton<IContentFormatAdapter, NotesMnemoFormatAdapter>();
        services.AddSingleton<IContentFormatAdapter, NotesMarkdownFormatAdapter>();
        services.AddSingleton<IContentFormatAdapter, FlashcardsMnemoFormatAdapter>();
        services.AddSingleton<IContentFormatAdapter, FlashcardsCsvFormatAdapter>();
        services.AddSingleton<IContentFormatAdapter, FlashcardsAnkiFormatAdapter>();
        services.AddSingleton<IContentFormatAdapter, MindmapsMnemoFormatAdapter>();

        // TrashMaintenance is resolved rather than injected into the coordinator. The coordinator also asks it for a pass.
        services.AddSingleton(sp => new TrashDatabase(sp.GetRequiredService<ILoggerService>()));
        services.AddSingleton<ITrashStore, TrashStore>();
        services.AddSingleton<IAssetCleanupStore, AssetCleanupStore>();
        services.AddSingleton<TrashSourceRegistry>();
        services.AddSingleton<TrashMaintenance>();
        services.AddSingleton<ITrashMaintenance>(sp => sp.GetRequiredService<TrashMaintenance>());
        services.AddSingleton<AssetCleanupWorker>();
        services.AddSingleton<ITrashService>(sp => new TrashService(
            sp.GetRequiredService<ITrashStore>(),
            sp.GetRequiredService<TrashSourceRegistry>(),
            sp.GetRequiredService<ILoggerService>(),
            sp.GetRequiredService<ITrashMaintenance>(),
            sp.GetRequiredService<TimeProvider>()));

        // Capture and an ordinary save share one writer so they cannot interleave.
        services.AddSingleton<IMindmapTrashStore>(sp => (IMindmapTrashStore)sp.GetRequiredService<IMindmapStore>());
        services.AddSingleton<ITrashSource, MindmapTrashSource>();
        services.AddSingleton<ITrashSource, LibraryFolderTrashSource>();
        services.AddSingleton<IAssetCleanupOwner, Mindmap.MindmapAssetCleanupOwner>();
        services.AddSingleton<ITrashSource, NoteTrashSource>();
        services.AddSingleton<ITrashSource, FlashcardDeckTrashSource>();
        services.AddSingleton<ITrashSource, FlashcardFactTrashSource>();
        services.AddSingleton<ITrashSource, FlashcardCardTrashSource>();
        services.AddSingleton<IAssetCleanupOwner, Flashcards.FlashcardAssetCleanupOwner>();

        services.AddSingleton<Mindmap.MindmapChangeBridge>();
        services.AddSingleton<Notes.NoteChangeBridge>();
        services.AddSingleton<Flashcards.FlashcardChangeBridge>();
        services.AddSingleton<Databases.DatabaseChangeBridge>();
        services.AddSingleton<Events.LibraryFolderChangeBridge>();
        services.AddSingleton<IChangeOriginAccessor, ChangeOriginAccessor>();

        services.AddSingleton<AppEventHub>();
        services.AddSingleton<IAppEventPublisher>(sp => sp.GetRequiredService<AppEventHub>());
        services.AddSingleton<IAppEventSource>(sp => sp.GetRequiredService<AppEventHub>());

        services.AddSingleton<ShutdownGate>();

        // The native file and folder choosers are registered whether or not a window attaches,
        // so the endpoint can answer "not here" instead of failing to resolve.
        services.AddSingleton<NativeFileDialogs>();
        services.AddSingleton<AppRestartCoordinator>();
        services.AddSingleton<Branding.BrandIconService>();
        services.AddSingleton<ProfileRestoreGrants>();

        // Process-wide because the chooser and the upload are separate requests.
        services.AddSingleton<ExportGrants>();

        services.AddSingleton<LegacyInstallWarning>();

        // App.LaunchAtStartup is only a stored value. This service makes the OS act on it.
        services.AddSingleton<Startup.LaunchAtStartupService>();

        // A singleton because the resolved update lives in the instance rather than the database.
        services.AddSingleton(new Updates.UpdateCheckOptions(AutomaticChecks: !devRun));
        services.AddSingleton<Updates.UpdateCoordinator>();

        services.AddSingleton<IThemeService, HeadlessThemeService>();
        services.AddSingleton<IOverlayService, HeadlessOverlayService>();
        services.AddSingleton<IToastService, HeadlessToastService>();
        services.AddSingleton<IUIService, HeadlessUIService>();

        services.AddSingleton<HeadlessNavigationService>();
        services.AddSingleton<INavigationService>(sp => sp.GetRequiredService<HeadlessNavigationService>());
        services.AddSingleton<INavigationRegistry>(sp => sp.GetRequiredService<HeadlessNavigationService>());

        services.AddSingleton<HeadlessSidebarService>();
        services.AddSingleton<ISidebarService>(sp => sp.GetRequiredService<HeadlessSidebarService>());

        services.AddSingleton<IWidgetRegistry, WidgetRegistry>();
        services.AddSingleton<IWidgetLayoutEngine, WidgetLayoutEngine>();
        services.AddSingleton<IOverviewLayoutStore, OverviewLayoutStore>();
        services.AddSingleton<IWidgetContext, WidgetContext>();

        services.AddSingleton<IStatisticsManager, StatisticsManager>();
        services.AddSingleton<NavigationStatisticsTracker>();
        services.AddSingleton<IGlobalSearchService, GlobalSearchService>();

        services.AddSingleton<IReadOnlyList<IModule>>(modules);
        var translationRegistry = new TranslationSourceRegistry();
        translationRegistry.Add(new EmbeddedBuiltInTranslationSource());
        foreach (var module in modules)
        {
            module.RegisterTranslationSources(translationRegistry);
        }

        services.AddSingleton<ILocalizationService>(sp => new LocalizationService(
            translationRegistry.Sources,
            sp.GetRequiredService<ILoggerService>(),
            "en"));
        // Expose the ordered sources so the i18n endpoints can serve the SPA the
        // merged bundle in the same precedence order the registry built.
        services.AddSingleton<IReadOnlyList<ITranslationSource>>(translationRegistry.Sources);
        services.AddSingleton<TranslationBundleService>();
        services.AddSingleton<IDateDisplayService, DateDisplayService>();

        var registrar = new ServiceRegistrar(services);
        foreach (var module in modules)
        {
            module.ConfigureServices(registrar);
        }

        var keybindManifestCollector = new KeybindManifestCollector();
        foreach (var module in modules)
        {
            module.RegisterKeybindManifest(keybindManifestCollector);
        }

        services.AddSingleton<IKeybindRepository, SqliteKeybindRepository>();
        services.AddSingleton<IKeyMap>(sp => new KeyMapService(
            sp.GetRequiredService<IKeybindRepository>(),
            sp.GetRequiredService<ILoggerService>(),
            keybindManifestCollector.GetAll()));
        // Keystroke matching and dispatch live in the browser. Those interfaces stay unbound.
    }

    /// <summary>The flashcard migration finishes before any endpoint serves a read. Both SQLite stores are warmed first.</summary>
    public static async Task InitializeBackendAsync(IServiceProvider services, IReadOnlyList<string> moduleDiscoveryFailures)
    {
        var logger = services.GetRequiredService<ILoggerService>();

        foreach (var failure in moduleDiscoveryFailures)
        {
            logger.Error("Mnemo.Host", $"Module discovery: {failure}");
        }

        // Sidebar registrations are pure metadata. They are safe to run in the host.
        var modules = services.GetRequiredService<IReadOnlyList<IModule>>();
        var sidebar = services.GetRequiredService<ISidebarService>();
        foreach (var module in modules)
        {
            module.RegisterSidebarItems(sidebar);
        }

        RegisterModuleWidgets(modules, services.GetRequiredService<IWidgetRegistry>(), services);

        var settings = services.GetRequiredService<ISettingsService>();
        var localization = services.GetRequiredService<ILocalizationService>();
        var savedLanguage = await Settings.AppLanguage.ResolveAsync(settings, localization).ConfigureAwait(false);
        await localization.SetLanguageAsync(savedLanguage).ConfigureAwait(false);

        // Has to run before any store upgrades. After that an older version refuses the database.
        if (await UpgradeCopy.MakeBeforeUpgradeAsync(MnemoAppPaths.GetLocalUserDataFile("mnemo.db"), logger).ConfigureAwait(false) is not null)
            services.GetService<NoteCommitStore>()?.UseCopyMadeAtStartup();

        try
        {
            await services.GetRequiredService<IFlashcardStoreMigrator>()
                .MigrateAsync().ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is not NewerSchemaException)
        {
            // A failed migration must not stop startup.
            logger.Error("Mnemo.Host", "Flashcard store migration failed during startup.", ex);
        }

        try
        {
            // Runs after the import. The import leaves the evidence this reads on its launch.
            await services.GetRequiredService<IFlashcardFactlessCardRepair>()
                .RepairAsync().ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is not NewerSchemaException)
        {
            logger.Error("Mnemo.Host", "Repair of flashcards without material failed during startup.", ex);
        }

        // Resolved for its constructor. A bridge nobody resolves never subscribes.
        _ = services.GetRequiredService<Mindmap.MindmapChangeBridge>();
        _ = services.GetRequiredService<Notes.NoteChangeBridge>();
        _ = services.GetRequiredService<Flashcards.FlashcardChangeBridge>();
        _ = services.GetRequiredService<Databases.DatabaseChangeBridge>();
        _ = services.GetRequiredService<Events.LibraryFolderChangeBridge>();

        try
        {
            await services.GetRequiredService<IFlashcardStore>()
                .InitializeAsync().ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is not NewerSchemaException)
        {
            // Data saved by a newer build stops startup with its message instead of opening without flashcards.
            // One corrupt or locked flashcards table must not take Notes and Settings down with it.
            logger.Error("Mnemo.Host", "Flashcard store initialization failed during startup.", ex);
        }

        try
        {
            await services.GetRequiredService<IDatabaseStore>()
                .InitializeAsync().ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is not NewerSchemaException)
        {
            // As for the flashcard store, a table that cannot open must not stop Notes from loading. Every call tries
            // to open it again.
            logger.Error("Mnemo.Host", "Database store initialization failed during startup.", ex);
        }

        _ = await services.GetRequiredService<IStorageProvider>()
            .LoadAsync<object>("__host_warmup__").ConfigureAwait(false);

        var libraryReady = false;
        try
        {
            // Runs after every store that owns an old folder layout has created its tables.
            await services.GetRequiredService<IMindmapStore>().InitializeAsync().ConfigureAwait(false);
            var library = services.GetRequiredService<ILibraryMigrator>();
            await library.MigrateAsync().ConfigureAwait(false);
            libraryReady = library.IsReady;
            if (!libraryReady)
                logger.Error("Mnemo.Host", $"Folder migration failed; folders, notes and the trash stay closed. {library.FailureMessage}");
        }
        catch (Exception ex) when (ex is not NewerSchemaException)
        {
            logger.Error("Mnemo.Host", "Folder migration failed during startup; folders, notes and the trash stay closed.", ex);
        }

        try
        {
            // Notes read folders. They stay closed while the folder migration is outstanding.
            if (libraryReady)
            {
                await services.GetRequiredService<INoteSidMigrator>()
                    .MigrateAsync().ConfigureAwait(false);
            }
        }
        catch (Exception ex)
        {
            // Serving a half-migrated corpus would be worse.
            logger.Error("Mnemo.Host", "Note sid migration failed during startup; note endpoints stay closed.", ex);
        }

        // Resolved for its constructor. The setting can change while the app is not running.
        await services.GetRequiredService<Startup.LaunchAtStartupService>()
            .ReconcileAsync().ConfigureAwait(false);
    }

    /// <summary>
    /// Repairs the database records in the background. Null when a migration has not finished because the notes
    /// cannot be read reliably then.
    /// </summary>
    public static Task? StartDatabaseRepair(IServiceProvider services, CancellationToken cancellationToken = default)
    {
        if (!services.GetRequiredService<ILibraryMigrator>().IsReady
            || !services.GetRequiredService<INoteSidMigrator>().IsComplete)
        {
            return null;
        }

        return Task.Run(async () =>
        {
            try
            {
                await services.GetRequiredService<IDatabaseStore>().RepairAsync(cancellationToken).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
            }
            catch (Exception ex)
            {
                services.GetRequiredService<ILoggerService>().Error("Mnemo.Host", "The database repair failed.", ex);
            }
        });
    }

    public static void RegisterModuleWidgets(
        IReadOnlyList<IModule> modules,
        IWidgetRegistry registry,
        IServiceProvider services)
    {
        foreach (var module in modules)
        {
            module.RegisterWidgets(registry, services);
        }
    }
}
