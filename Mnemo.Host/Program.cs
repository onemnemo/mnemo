using System.Diagnostics;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Proofing;
using Mnemo.Host.Backup;
using Mnemo.Host.Branding;
using Mnemo.Host.Chrome;
using Mnemo.Host.Composition;
using Mnemo.Host.Contracts;
using Mnemo.Host.Databases;
using Mnemo.Host.Events;
using Mnemo.Host.Flashcards;
using Mnemo.Host.I18n;
using Mnemo.Host.Keybinds;
using Mnemo.Host.Inbox;
using Mnemo.Host.Library;
using Mnemo.Host.Lifecycle;
using Mnemo.Host.Mindmap;
using Mnemo.Host.Nav;
using Mnemo.Host.Notes;
using Mnemo.Host.Overview;
using Mnemo.Host.Proofing;
using Mnemo.Host.Profile;
using Mnemo.Host.Settings;
using Mnemo.Host.Startup;
using Mnemo.Host.Statistics;
using Mnemo.Host.Sync;
using Mnemo.Host.Transfer;
using Mnemo.Host.Trash;
using Mnemo.Host.Updates;
using Mnemo.Host.Web;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.ProfileBackup;
using Photino.NET;
using Velopack;

namespace Mnemo.Host;

public static class Program
{
    internal const string WaitForProcessArgument = "--wait-for-process";

    // Kept past the server lifetime so a window that fails to open can still report in the saved language.
    private static ILocalizationService? _localization;

    [STAThread]
    public static int Main(string[] args)
    {
        CrashLog.InstallProcessHandlers();

        try
        {
            // Startup work before this call also runs during install and removal.
            VelopackApp.Build().Run();

            return Run(args);
        }
        catch (Exception ex)
        {
            if (OperatingSystem.IsLinux() && LinuxNativeDependencies.DescribeMissingPackage(ex) is { } missing)
            {
                CrashLog.Write(missing, ex);
                FatalDialog.ShowError(
                    LinuxNativeDependencies.Title(_localization),
                    LinuxNativeDependencies.DescribeMissingPackage(ex, FatalDialog.SafeLogsDirectory(), _localization) ?? missing);
                return 1;
            }

            CrashLog.Write("Mnemo.Host could not start.", ex);
            FatalDialog.ShowStartupFailure(ex);
            return 1;
        }
    }

    private static int Run(string[] args)
    {
        if (OperatingSystem.IsLinux() && Environment.GetEnvironmentVariable("WEBKIT_DISABLE_DMABUF_RENDERER") is null)
        {
            // WebKitGTK's DMA-BUF renderer blanks windows on some Wayland and NVIDIA stacks.
            Environment.SetEnvironmentVariable("WEBKIT_DISABLE_DMABUF_RENDERER", "1");

            // Native getenv cannot see the managed write so this call must stay.
            SetNativeEnvironmentVariable("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }

        var options = HostOptions.Parse(args);
        WaitForPredecessor(args);
        var startupLogger = new LoggerService();
        CrashLog.UseLogger(startupLogger);

        // Settled before the profile is opened so a second launch exits without touching the database.
        var dataRoot = MnemoAppPaths.GetLocalUserDataRoot();
        var claim = Task.Run(() => PrimaryInstance.ClaimOrActivateAsync(
            dataRoot,
            options.DevMode ? PrimaryInstance.DevRole : PrimaryInstance.AppRole,
            HandOverPatience,
            startupLogger)).GetAwaiter().GetResult();
        if (claim.Primary is null)
        {
            if (claim.Activated)
                return 0;

            FatalDialog.ShowNotice(
                StartupText.Get("AlreadyRunningTitle"),
                StartupText.Get("AlreadyRunningBody"));
            return 1;
        }

        using var primary = claim.Primary;
        // Loads the SQLite engine while the server is built. The build does not need it yet.
        StartupWarmUp.LoadSqliteInBackground(startupLogger);
        var activation = new WindowActivation(startupLogger);
        primary.Listen(activation.Activate, startupLogger);
        using var instanceLock = HostInstanceLock.Acquire();

        Task.Run(() => ProfileRestoreStartup.ApplyPendingAsync(
            dataRoot,
            CurrentAppVersion(),
            startupLogger,
            allowProfileReplacement: !instanceLock.AnotherInstanceIsRunning())).GetAwaiter().GetResult();
        // A killed backup can leave cleartext scratch behind so removal must not delay the window.
        _ = Task.Run(() => ProfileBackupScratch.SweepAbandoned(dataRoot, startupLogger));

        // Photino needs the window on this STA thread so server startup completes first.
        var server = Task.Run(() => StartServerAsync(options, startupLogger, instanceLock)).GetAwaiter().GetResult();
        _localization = server.App.Services.GetRequiredService<ILocalizationService>();
        StartupText.Use(_localization);
        var restart = false;
        try
        {
            RunWindow(options, server, activation);
            restart = server.App.Services.GetRequiredService<AppRestartCoordinator>().Requested;
            return 0;
        }
        finally
        {
            // From here a launch waits for the claim instead of handing over to a closing instance.
            Task.Run(primary.StopListeningAsync).GetAwaiter().GetResult();
            StopServer(server);
            if (restart)
                Relaunch(args);
        }
    }

    // Writes through libc so native code can see the variable with getenv.
    [SupportedOSPlatform("linux")]
    private static void SetNativeEnvironmentVariable(string name, string value)
    {
        try
        {
            setenv(name, value, 1);
        }
        catch (Exception ex)
        {
            // The symbol is missing on some non-glibc distributions so the managed write alone is used.
            CrashLog.Write($"Native setenv is unavailable for {name}.", ex);
        }
    }

    [DllImport("libc", SetLastError = true)]
    private static extern int setenv(
        [MarshalAs(UnmanagedType.LPUTF8Str)] string name,
        [MarshalAs(UnmanagedType.LPUTF8Str)] string value,
        int overwrite);

    private static void StopServer(ServerHandle server)
    {
        try
        {
            Task.Run(async () =>
            {
                await server.App.StopAsync().ConfigureAwait(false);
                await server.App.DisposeAsync().ConfigureAwait(false);
            }).GetAwaiter().GetResult();
        }
        catch (Exception ex)
        {
            // An exception here would replace the one already on its way up.
            CrashLog.Write("Mnemo.Host could not shut the server down cleanly.", ex);
        }
    }

    private static string CurrentAppVersion()
    {
        var assembly = Assembly.GetEntryAssembly();
        return assembly?.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion
            ?? assembly?.GetName().Version?.ToString()
            ?? "0.0.0";
    }

    private static void Relaunch(string[] args)
    {
        try
        {
            var executable = Startup.LaunchAtStartupService.ResolveAutostartExecutable(
                OperatingSystem.IsLinux(),
                Environment.GetEnvironmentVariable("APPIMAGE"),
                Environment.ProcessPath)
                ?? throw new InvalidOperationException("The current executable path is unavailable.");
            var start = new ProcessStartInfo(executable) { UseShellExecute = false };
            if (string.Equals(Path.GetFileNameWithoutExtension(executable), "dotnet", StringComparison.OrdinalIgnoreCase))
            {
                var assemblyPath = Assembly.GetEntryAssembly()?.Location
                    ?? throw new InvalidOperationException("The entry assembly path is unavailable.");
                start.ArgumentList.Add(assemblyPath);
            }
            foreach (var argument in RelaunchArguments(args, Environment.ProcessId))
                start.ArgumentList.Add(argument);
            Process.Start(start);
        }
        catch (Exception ex)
        {
            // The staged restore stays pending so a manual launch can apply it.
            CrashLog.Write("Mnemo could not relaunch to finish the profile restore.", ex);
        }
    }

    internal static IReadOnlyList<string> RelaunchArguments(IReadOnlyList<string> args, int processId)
    {
        var result = new List<string>();
        for (var i = 0; i < args.Count; i++)
        {
            if (args[i] == WaitForProcessArgument)
            {
                if (i + 1 < args.Count)
                    i++;
                continue;
            }
            result.Add(args[i]);
        }
        result.Add(WaitForProcessArgument);
        result.Add(processId.ToString(System.Globalization.CultureInfo.InvariantCulture));
        return result;
    }

    internal static int? PredecessorProcessId(IReadOnlyList<string> args)
    {
        for (var i = args.Count - 2; i >= 0; i--)
        {
            if (args[i] == WaitForProcessArgument &&
                int.TryParse(args[i + 1], out var processId) && processId > 0)
            {
                return processId;
            }
        }
        return null;
    }

    private static void WaitForPredecessor(IReadOnlyList<string> args)
    {
        var processId = PredecessorProcessId(args);
        if (processId is null || processId == Environment.ProcessId)
            return;
        try
        {
            using var predecessor = Process.GetProcessById(processId.Value);
            if (!predecessor.WaitForExit(milliseconds: 60_000))
                throw new TimeoutException("The previous Mnemo process did not exit within one minute.");
        }
        catch (ArgumentException)
        {
            // The predecessor exited before the handle was opened.
        }
    }

    private sealed record ServerHandle(WebApplication App, string ApiBaseUrl, string WindowUrl, string SpellcheckLanguage);

    private static async Task<ServerHandle> StartServerAsync(
        HostOptions options,
        ILoggerService startupLogger,
        HostInstanceLock instanceLock)
    {
        // The port is part of the window origin so production keeps the same port across launches.
        using var reservation = options.DevMode ? null : LoopbackPort.Reserve();
        var apiPort = reservation?.Port ?? options.DevApiPort;

        // The slim builder leaves out HTTPS, QUIC and most log providers. This server is plain HTTP on loopback.
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.ConfigureKestrel(kestrel =>
        {
            // Dev keeps a fixed port so the Vite proxy has a stable target.
            kestrel.Listen(IPAddress.Loopback, apiPort);
        });
        builder.Configuration["AllowedHosts"] = "localhost;127.0.0.1";
        builder.Logging.ClearProviders();

        // Signals must close the window before cancelling the event stream used by the save
        // handshake.
        WindowHostLifetime.Install(builder.Services);

        var modules = HostComposition.DiscoverModules(out var discoveryFailures);
        HostComposition.AddMnemoBackend(builder.Services, modules, startupLogger, instanceLock, devRun: options.DevMode);

        var app = builder.Build();
        var logger = app.Services.GetRequiredService<ILoggerService>();

        // Packaged builds have no console so the app logger is the only place these lines reach.
        CrashLog.UseLogger(logger);

        var bearerToken = LocalApiSecurity.MintBearerToken();
        var imageCookie = ImageCookie.Mint(apiPort);

        app.UseExceptionHandler(errorApp => errorApp.Run(async ctx =>
        {
            if (ctx.Features.Get<IExceptionHandlerFeature>()?.Error is { } error)
            {
                ctx.RequestServices.GetRequiredService<ILoggerService>()
                    .Error("Mnemo.Host", $"Unhandled error for {ctx.Request.Method} {ctx.Request.Path}.", error);
            }

            ctx.Response.StatusCode = StatusCodes.Status500InternalServerError;
            await ctx.Response.WriteAsJsonAsync(new ErrorDto("internal_error", "Unhandled server error.")).ConfigureAwait(false);
        }));
        app.Use(new IdleMemoryTrim().InvokeAsync);
        app.UseLoopbackHostGuard();
        app.UseApiBearerToken(bearerToken, imageCookie, "/api/health");
        app.UseChangeOrigin();
        app.Use((context, next) => context.RequestServices.GetRequiredService<Assets.StartupAssetSweep>().GateAsync(context, next));

        app.MapGet("/api/health", () => new HealthDto("ok"));
        app.MapGet("/api/app/info", (IUpdateService updates) => new AppInfoDto(updates.CurrentDisplayVersion, options.DevMode));

        app.MapGet("/api/i18n/languages", (TranslationBundleService i18n) => i18n.GetLanguagesAsync());
        app.MapGet("/api/i18n/{culture}", (string culture, TranslationBundleService i18n, CancellationToken cancellationToken) =>
            i18n.GetBundleAsync(culture, cancellationToken));

        app.MapEventStream();
        app.MapLifecycle();
        app.MapBrandIcon();
        app.MapExportFile();
        app.MapProfileBackup();
        app.MapSettings();
        app.MapProfileAssets();
        app.MapKeybinds();
        app.MapNav();
        app.MapSearch();
        app.MapFlashcardLibrary();
        app.MapFlashcardCards();
        app.MapFlashcardReschedule();
        app.MapFlashcardFacts();
        app.MapFlashcardAssets();
        app.MapFlashcardStudySessions();
        app.MapFlashcardTests();
        app.MapFlashcardPresets();
        app.MapFlashcardTransfer();
        app.MapProofing();
        app.MapNotes();
        app.MapDatabases();
        app.MapNoteFolders();
        app.MapLibraryTree();
        app.MapInbox();
        app.MapNoteAssets();
        app.MapNoteTransfer();
        app.MapNotePdf();
        app.MapMindmapLibrary();
        app.MapMindmapTemplates();
        app.MapMindmaps();
        app.MapMindmapAssets();
        app.MapMindmapTransfer();
        app.MapPackageTransfer();
        app.MapOverview();
        app.MapStatistics();
        app.MapTrash();
        app.MapUpdates();
        app.MapSync();

        if (options.DevMode)
        {
            app.MapPost("/api/dev/toast", (IToastService toasts) =>
            {
                toasts.SpawnToast(ToastType.Info, TimeSpan.FromSeconds(4), "Server toast",
                    "Pushed from Mnemo.Host over /api/events.");
                return Results.NoContent();
            });
        }

        if (!options.DevMode)
        {
            var spaRoot = ResolveSpaRoot(options);
            var templatedIndex = SpaHosting.LoadTemplatedIndex(spaRoot, bearerToken);
            SpaHosting.MapSpa(app, spaRoot, templatedIndex, imageCookie);
            logger.Info(CrashLog.Category, $"Serving SPA from {spaRoot}");
        }

        // Migrations finish before Kestrel accepts a request.
        await HostComposition.InitializeBackendAsync(app.Services, discoveryFailures).ConfigureAwait(false);

        // Seeded before the initial settings snapshot is served.
        _ = await app.Services.GetRequiredService<IUpdateService>().GetChannelAsync().ConfigureAwait(false);

        // Resolved here since the STA thread must not block on a settings read.
        var active = await app.Services.GetRequiredService<IProofingService>()
            .ResolveActiveAsync(CancellationToken.None).ConfigureAwait(false);
        var appLanguage = await Settings.AppLanguage.ResolveAsync(
            app.Services.GetRequiredService<ISettingsService>(),
            app.Services.GetRequiredService<ILocalizationService>()).ConfigureAwait(false);
        // The window checker is keyed by bare language so the primary subtag is used.
        var spellcheckLanguage = PrimarySubtag(
            active.Count > 0 ? active[0] : appLanguage);

        // Kestrel cannot bind a port this process still holds so the reservation is released here.
        reservation?.Dispose();

        await app.StartAsync().ConfigureAwait(false);

        // A quit or crash skips on-close cleanup so each launch collects what was left behind.
        app.Services.GetRequiredService<Notes.NoteAssets>().Sweeper.SweepInBackground();
        app.Services.GetRequiredService<Assets.StartupAssetSweep>().RunInBackground();
        app.Services.GetRequiredService<Assets.DuplicateImageFold>().RunInBackground();
        // Runs in the background since the routes gate themselves on it.
        app.Services.GetRequiredService<TrashMaintenance>().StartInBackground();
        // Runs in the background because a large database takes a while to copy. Notes keep their old format until it
        // is done.
        if (app.Services.GetRequiredService<INoteSidMigrator>().IsComplete)
            _ = Task.Run(() => app.Services.GetRequiredService<NoteCommitStore>().EnableBlockRowsAsync());
        // Runs in the background. Skipped until both migrations have finished.
        if (HostComposition.StartDatabaseRepair(app.Services, app.Lifetime.ApplicationStopping) is { } repaired)
            _ = DatabaseTrash.SweepAsync(app.Services, repaired, DateTimeOffset.UtcNow, app.Lifetime.ApplicationStopping);

        var apiBaseUrl = ResolveBoundAddress(app);
        logger.Info(CrashLog.Category, $"API listening on {apiBaseUrl}");
        if (!options.DevMode)
            StartupWarmUp.RunInBackground(apiBaseUrl, bearerToken, appLanguage, logger);

        if (!options.DevMode && apiPort != LoopbackPort.Preferred)
        {
            // A different port is a different origin so saved web storage would not carry over.
            logger.Warning(CrashLog.Category,
                $"Port {LoopbackPort.Preferred} was taken, so this launch bound {apiPort}. Saved theme, dock width and last route will not carry over.");
        }

        if (options.DevMode)
        {
            var infoPath = DevServerInfo.Write(new Uri(apiBaseUrl).Port, bearerToken);
            if (infoPath is null)
                logger.Warning(CrashLog.Category, "Could not locate mnemo-web to write .dev/api.json; set MNEMO_DEV_INFO_FILE. Proxied API calls will be unauthorized.");
            else
                logger.Info(CrashLog.Category, $"Dev API info written to {infoPath}");

            await WaitForDevServerAsync(options.DevServerUrl, logger).ConfigureAwait(false);
        }

        var windowUrl = options.DevMode ? options.DevServerUrl : apiBaseUrl + "/";
        logger.Info(CrashLog.Category,
            $"MODE={(options.DevMode ? "DEV" : "PROD")} API_BASE={apiBaseUrl} WINDOW_URL={windowUrl}");
        return new ServerHandle(app, apiBaseUrl, windowUrl, spellcheckLanguage);
    }

    private static string PrimarySubtag(string tag)
    {
        var cut = tag.IndexOfAny(['-', '_']);
        return cut < 0 ? tag : tag[..cut];
    }

    // Long enough for a note commit yet short enough not to look like the app refusing to quit.
    private static readonly TimeSpan ShutdownGrace = TimeSpan.FromSeconds(3);

    // Outlasts the save grace and server shutdown of an instance that is exiting.
    private static readonly TimeSpan HandOverPatience = TimeSpan.FromSeconds(15);

    private static void RunWindow(HostOptions options, ServerHandle server, WindowActivation activation)
    {
        var url = server.WindowUrl;
        var logger = server.App.Services.GetRequiredService<ILoggerService>();

        var app = new PhotinoApplication();
        var bounds = WindowSizing.Resolve();

        var window = new PhotinoWindow()
            .SetTitle("Mnemo")
            .SetUseOsDefaultSize(false)
            .SetSize(bounds.Width, bounds.Height)
            .SetMinSize(bounds.MinWidth, bounds.MinHeight)
            .SetDevToolsEnabled(options.DevTools)
            // WebView2 otherwise shows the destination URL in a status bubble on hover.
            .SetStatusBarEnabled(false)
            .SetZoomEnabled(false)
            .Center();

        if (OperatingSystem.IsWindows())
        {
            // PhotinoX would otherwise use %LOCALAPPDATA%\Photino for the WebView2 profile.
            var userDataFolder = Path.Combine(MnemoAppPaths.GetLocalUserDataRoot(), "webview");
            window.SetUserDataFolder(userDataFolder);
            WebViewSpellcheck.Apply(userDataFolder, server.SpellcheckLanguage, logger);
        }

        WindowChrome.Configure(window, logger);
        if (OperatingSystem.IsMacOS())
        {
            MacWindow.Attach(window, options.DevTools, logger, server.App.Services.GetRequiredService<ILocalizationService>());

            // Cmd+Q and logout become a window close so every exit goes through the save gate.
            // Only the first request closes since a repeat would skip the save.
            var gate = server.App.Services.GetRequiredService<ShutdownGate>();
            app.RegisterShutdownRequestedHandler((_, e) =>
            {
                e.Cancel = true;
                if (gate.IsDraining)
                    return;

                try
                {
                    window.Close();
                }
                catch (InvalidOperationException)
                {
                }
            });
        }
        AttachShutdownGate(window, server.App.Services);
        ExitSignals.Attach(window, logger);
        server.App.Services.GetRequiredService<NativeFileDialogs>().Attach(window);
        server.App.Services.GetRequiredService<AppRestartCoordinator>().Attach(window);
        server.App.Services.GetRequiredService<BrandIconService>().Attach(window);
        activation.Attach(window);

        logger.Info(CrashLog.Category, $"Load({url})");
        window.Load(url);

        // Calling Show first would double-create the window and trip Run's STA check on Windows.
        app.Run(window);
    }

    // Waiting on the UI thread would deadlock since the message loop finishes the save.
    private static void AttachShutdownGate(PhotinoWindow window, IServiceProvider services)
    {
        var gate = services.GetRequiredService<ShutdownGate>();
        var events = services.GetRequiredService<IAppEventPublisher>();
        var logger = services.GetRequiredService<ILoggerService>();
        var restart = services.GetRequiredService<AppRestartCoordinator>();

        window.RegisterClosingHandler((_, e) =>
        {
            // A second close press means the user is done waiting.
            if (!gate.TryBeginDrain())
                return;

            e.Cancel = true;
            var listeners = events.Publish(new AppEvent(ShutdownGate.EventName, new { graceMs = (int)ShutdownGrace.TotalMilliseconds }));

            _ = Task.Run(async () =>
            {
                var verdict = await gate.WaitForVerdictAsync(ShutdownGrace).ConfigureAwait(false);

                if (verdict == ShutdownVerdict.Cancelled)
                {
                    // Re-armed so the next close does not skip the save and prompt.
                    gate.Reset();
                    restart.CancelRequest();
                    return;
                }

                if (verdict == ShutdownVerdict.TimedOut)
                    logger.Warning(CrashLog.Category, listeners == 0
                        ? "No client was listening on the event stream, so nothing was asked to save; closing anyway."
                        : "No client answered before the shutdown grace expired; closing anyway.");

                window.Invoke(window.Close);
            });
        });
    }

    private static string ResolveBoundAddress(WebApplication app)
    {
        var addresses = app.Services.GetRequiredService<IServer>()
            .Features.Get<IServerAddressesFeature>()?.Addresses;
        var address = addresses?.FirstOrDefault()
            ?? throw new InvalidOperationException("Kestrel reported no bound address.");

        // Kestrel reports the wildcard form so the address is pinned back to loopback.
        return address.Replace("[::]", "127.0.0.1").Replace("0.0.0.0", "127.0.0.1").TrimEnd('/');
    }

    private static string ResolveSpaRoot(HostOptions options)
    {
        if (!string.IsNullOrWhiteSpace(options.SpaRootOverride))
            return Path.GetFullPath(options.SpaRootOverride);

        var defaultRoot = Path.Combine(AppContext.BaseDirectory, "wwwroot");
        if (Directory.Exists(defaultRoot))
            return defaultRoot;

        throw new InvalidOperationException(
            "No SPA to serve. Build mnemo-web and set MNEMO_SPA_ROOT to its dist folder (or publish it as wwwroot next to the executable), or run with --dev.");
    }

    private static async Task WaitForDevServerAsync(string url, ILoggerService logger)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(2) };
        var deadline = DateTime.UtcNow + TimeSpan.FromSeconds(60);
        var reported = false;
        while (DateTime.UtcNow < deadline)
        {
            try
            {
                using var response = await http.GetAsync(url).ConfigureAwait(false);
                return;
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
            }

            if (!reported)
            {
                logger.Info(CrashLog.Category, $"Waiting for the Vite dev server at {url} (npm run dev in mnemo-web)...");
                reported = true;
            }

            await Task.Delay(500).ConfigureAwait(false);
        }

        logger.Warning(CrashLog.Category, $"Dev server at {url} not reachable after 60s; opening the window anyway.");
    }
}
