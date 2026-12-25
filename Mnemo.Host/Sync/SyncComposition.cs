using System.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Services;
using Mnemo.Sync;
using Mnemo.Host.Events;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.ProfileBackup;
using Mnemo.Infrastructure.Services.Sync.Adapters;
using Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;
using Mnemo.Sync.Assets;
using Mnemo.Sync.Engine;
using Mnemo.Sync.Setup;
using Mnemo.Sync.State;
using Mnemo.Sync.Transports.GoogleDrive;

namespace Mnemo.Host.Sync;

/// <summary>Registers the coordinator as a hosted service with its Google account and adapters.</summary>
public static class SyncComposition
{
    public const string HttpClientName = "sync-google";

    public static IServiceCollection AddMnemoSync(this IServiceCollection services)
    {
        // Each Drive request has its own time limit. The client must not add one.
        services.AddHttpClient(HttpClientName, client => client.Timeout = Timeout.InfiniteTimeSpan);
        services.AddSingleton<SyncHintBridge>();
        services.AddSingleton(sp =>
        {
            // Nothing else asks for the bridge. It has to exist to subscribe to the change events.
            _ = sp.GetRequiredService<SyncHintBridge>();
            return new SyncCoordinator(
                BuildOptions(sp),
                sp.GetRequiredService<IAppEventPublisher>(),
                sp.GetRequiredService<ILoggerService>(),
                sp.GetRequiredService<TimeProvider>());
        });
        services.AddHostedService(sp => sp.GetRequiredService<SyncCoordinator>());
        return services;
    }

    private static SyncCoordinatorOptions BuildOptions(IServiceProvider sp)
    {
        var directory = MnemoAppPaths.GetSyncDirectory();
        var secrets = SyncFiles.CreateSecretStore(directory);
        var logger = sp.GetRequiredService<ILoggerService>();
        var instanceLock = sp.GetRequiredService<Lifecycle.HostInstanceLock>();
        var localization = sp.GetRequiredService<ILocalizationService>();
        return new SyncCoordinatorOptions
        {
            SyncDirectory = directory,
            Secrets = secrets,
            Account = secrets is null ? null : BuildAccount(sp, secrets, directory, logger),
            Adapters = () => Adapters(sp),
            DatabasesExist = ct => sp.GetRequiredService<IDatabaseStore>().AnyExistAsync(ct),
            Hints = sp.GetRequiredService<SyncHints>(),
            Assets = sp.GetRequiredService<ISyncAssetStore>(),
            PendingAssets = sp.GetRequiredService<SyncPendingAssets>(),
            AnotherInstanceRunning = instanceLock.AnotherInstanceIsRunning,
            RestoreUnfinished = () => ProfileRestoreStartup.IsUnfinished(MnemoAppPaths.GetLocalUserDataRoot()),
            OpenBrowser = OpenBrowser,
            SignInPages = () => new GoogleSignInPages(
                Translated(localization, "BrowserSignedIn", GoogleSignInPages.English.SignedIn),
                Translated(localization, "BrowserSignInFailed", GoogleSignInPages.English.Failed)),
        };
    }

    private static ISyncCloudAccount? BuildAccount(IServiceProvider sp, ISecretStore secrets, string directory, ILoggerService logger)
    {
        GoogleOAuthClient? client;
        try
        {
            client = GoogleClientConfig.Resolve();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException or System.Text.Json.JsonException)
        {
            logger.Error("Sync", $"The Google client named by {GoogleClientConfig.FileVariable} could not be read.", ex);
            return null;
        }
        if (client is null)
            return null;

        var http = sp.GetRequiredService<IHttpClientFactory>().CreateClient(HttpClientName);
        var time = sp.GetRequiredService<TimeProvider>();
        var tokens = new GoogleTokenSource(http, client, secrets, time);
        var transport = new GoogleDriveTransport(http, tokens, time, cache: new FileSyncCacheStore(Path.Combine(directory, SyncFiles.CacheDirectoryName)));
        return new GoogleSyncAccount(secrets, new GoogleDesktopSignIn(tokens, client, secrets), transport);
    }

    private static IReadOnlyList<ISyncEntityAdapter> Adapters(IServiceProvider sp)
    {
        var trash = sp.GetRequiredService<ITrashService>();
        var storage = sp.GetRequiredService<IStorageProvider>();
        var folders = sp.GetRequiredService<INoteFolderService>();
        var adapters = new List<ISyncEntityAdapter>
        {
            new NoteFolderSyncAdapter(folders, trash),
            new NoteSyncAdapter(sp.GetRequiredService<INoteService>(), folders, trash, storage, sp.GetRequiredService<INoteTrashStore>(), sp.GetRequiredService<INoteCommitStore>()),
            new MindmapSyncAdapter(sp.GetRequiredService<IMindmapStore>(), trash),
            new SettingsSyncAdapter(storage, (ISettingsCacheInvalidator)sp.GetRequiredService<ISettingsService>()),
        };
        adapters.AddRange(FlashcardSyncAdapters.Create(sp.GetRequiredService<IFlashcardStore>(), trash));
        return adapters;
    }

    // The sign-in address is built by the sign-in itself and is always https.
    private static Task OpenBrowser(Uri address)
    {
        Process.Start(new ProcessStartInfo(address.AbsoluteUri) { UseShellExecute = true });
        return Task.CompletedTask;
    }

    private static string Translated(ILocalizationService localization, string key, string fallback)
    {
        var text = localization.T(key, "Sync");
        return string.IsNullOrWhiteSpace(text) || text == key ? fallback : text;
    }
}
