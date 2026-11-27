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
using Mnemo.Host.Trash;
using Mnemo.Host.Updates;
using Mnemo.Host.Web;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.ProfileBackup;
using Photino.NET;
using Velopack;

namespace Mnemo.Host;

public static class Program
{
    internal const string WaitForProcessArgument = "--wait-for-process";

    /// <summary>
    /// The server's localization once it has loaded the saved language, kept past the server's
    /// own lifetime so a window that fails to open can still say why in that language.
    /// </summary>
    private static ILocalizationService? _localization;

    [STAThread]
    public static int Main(string[] args)
    {
        CrashLog.InstallProcessHandlers();

        try
        {
            // Velopack hooks may exit the process here. Startup work before this call also runs
            // during installation and removal.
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
            // WebKitGTK's DMA-BUF renderer blanks windows on some Wayland/NVIDIA
            // stacks and PhotinoX's native layer does not handle it; disable it
            // proactively unless the user explicitly chose a value.
            Environment.SetEnvironmentVariable("WEBKIT_DISABLE_DMABUF_RENDERER", "1");

            // The managed write above is invisible to native getenv on Unix, so this
            // call is not a duplicate to remove.
            SetNativeEnvironmentVariable("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }

        var options = HostOptions.Parse(args);
        WaitForPredecessor(args);
        var startupLogger = new LoggerService();
        CrashLog.UseLogger(startupLogger);

        // Settled before anything opens the profile: a second launch hands over to the window
        // already running on it and exits without touching the database.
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

            // The holder is shutting down or hung; say so rather than exit silently.
            FatalDialog.ShowNotice(
                "Mnemo is still running",
                "Mnemo is still running but did not respond, so it was not opened a second time. Wait a moment and try again, or close Mnemo first.");
            return 1;
        }

        using var primary = claim.Primary;
        var activation = new WindowActivation(startupLogger);
        primary.Listen(activation.Activate, startupLogger);
        using var instanceLock = HostInstanceLock.Acquire();

        Task.Run(() => ProfileRestoreStartup.ApplyPendingAsync(
            dataRoot,
            CurrentAppVersion(),
            startupLogger,
            allowProfileReplacement: !instanceLock.AnotherInstanceIsRunning())).GetAwaiter().GetResult();
        // A killed backup can leave gigabytes of cleartext scratch; removing it must not delay the window.
        _ = Task.Run(() => ProfileBackupScratch.SweepAbandoned(dataRoot, startupLogger));

        // Photino needs the window on this (STA) entry thread, so asynchronous server startup
        // is completed before the native message loop takes ownership of this thread.
        var server = Task.Run(() => StartServerAsync(options, startupLogger, instanceLock)).GetAwaiter().GetResult();
        _localization = server.App.Services.GetRequiredService<ILocalizationService>();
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

    /// <summary>
    /// Writes an environment variable through libc, so native code started in this
    /// process (WebKitGTK, GTK itself) can see it with getenv.
    /// </summary>
    [SupportedOSPlatform("linux")]
    private static void SetNativeEnvironmentVariable(string name, string value)
    {
        try
        {
            setenv(name, value, 1);
        }
        catch (Exception ex)
        {
            // Some minimal or non-glibc distribution without the symbol. The managed
            // write already covers every read this app's own code makes.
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
            // This runs on the way out of a fault as often as a clean exit, and an
            // exception thrown here would replace the one already on its way up.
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
            // The staged restore remains pending, so a manual launch can still apply it.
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
            // The predecessor exited before this process opened its handle.
        }
    }

    private sealed record ServerHandle(WebApplication App, string ApiBaseUrl, string WindowUrl, string SpellcheckLanguage);

    private static async Task<ServerHandle> StartServerAsync(
        HostOptions options,
        ILoggerService startupLogger,
        HostInstanceLock instanceLock)
    {
        // The port is part of the origin the window loads, and the browser partitions web
        // storage by origin, so production resolves the same port on every launch instead
        // of taking whatever the OS offers. The reservation holds the port bound until
        // Kestrel is ready to take it, which is half a second of module discovery, backend
        // init and migrations away.
        using var reservation = options.DevMode ? null : LoopbackPort.Reserve();
        var apiPort = reservation?.Port ?? options.DevApiPort;

        var builder = WebApplication.CreateBuilder();
        builder.WebHost.ConfigureKestrel(kestrel =>
        {
            // Loopback only, never 0.0.0.0. Dev keeps its own fixed port so the Vite proxy
            // has a stable target across host restarts.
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

        // From here on a fault has somewhere better to go than the file fallback, and
        // every line below reaches a packaged build's log rather than a console it has not
        // got.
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
        app.UseLoopbackHostGuard();
        app.UseApiBearerToken(bearerToken, imageCookie, "/api/health");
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
        app.MapOverview();
        app.MapStatistics();
        app.MapTrash();
        app.MapUpdates();

        if (options.DevMode)
        {
            // Dev-only: poke the app-events channel end to end (server -> SSE -> SPA toast).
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

        // Migration and storage warm-up complete before Kestrel accepts a request,
        // preserving the ordering guarantee the Avalonia app enforces at startup.
        await HostComposition.InitializeBackendAsync(app.Services, discoveryFailures).ConfigureAwait(false);

        // Seed the channel before serving the initial settings snapshot.
        _ = await app.Services.GetRequiredService<IUpdateService>().GetChannelAsync().ConfigureAwait(false);

        // Resolved here, on the async startup path. Bridging it onto Photino's STA
        // thread with a Task.Run/GetResult in RunWindow blocks window creation on a
        // settings read. The service provider is already live at this point, so the
        // resolved value rides along on ServerHandle.
        var active = await app.Services.GetRequiredService<IProofingService>()
            .ResolveActiveAsync(CancellationToken.None).ConfigureAwait(false);
        var appLanguage = await Settings.AppLanguage.ResolveAsync(
            app.Services.GetRequiredService<ISettingsService>(),
            app.Services.GetRequiredService<ILocalizationService>()).ConfigureAwait(false);
        // The window's own checker is keyed by bare language, so the first proofing language is cut
        // back to its primary subtag. Handing it a full tag enables no dictionary at all. With no
        // dictionary installed the app language stands in: it is the one language choice the user
        // still makes, and the one a profile without a Mnemo dictionary is most likely writing in.
        var spellcheckLanguage = PrimarySubtag(
            active.Count > 0 ? active[0] : appLanguage);

        // Kestrel cannot bind a port this process is still listening on, so the handover
        // happens here and nowhere earlier.
        reservation?.Dispose();

        await app.StartAsync().ConfigureAwait(false);

        // A quit or crash skips the on-close cleanup, so every launch collects what got left
        // behind. Backgrounded so startup never waits on it; the sweeper defers itself the
        // moment an editing session opens.
        app.Services.GetRequiredService<Notes.NoteAssets>().Sweeper.SweepInBackground();
        app.Services.GetRequiredService<Assets.StartupAssetSweep>().RunInBackground();
        app.Services.GetRequiredService<Assets.DuplicateImageFold>().RunInBackground();
        // Reconciles the trash against what the modules actually hold, then keeps expiry and the
        // file cleanup queue moving. Backgrounded because the routes gate themselves on it, so
        // nothing needs the window to wait.
        app.Services.GetRequiredService<TrashMaintenance>().StartInBackground();

        var apiBaseUrl = ResolveBoundAddress(app);
        logger.Info(CrashLog.Category, $"API listening on {apiBaseUrl}");

        if (!options.DevMode && apiPort != LoopbackPort.Preferred)
        {
            // Worth a line of its own: a launch off the preferred port has a different
            // origin, so the window opens with none of the web storage the last one left,
            // and the app looks like it forgot the user's settings.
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

    /// <summary>The language part of a tag, so <c>en-US</c> becomes <c>en</c>.</summary>
    private static string PrimarySubtag(string tag)
    {
        var cut = tag.IndexOfAny(['-', '_']);
        return cut < 0 ? tag : tag[..cut];
    }

    /// <summary>
    /// How long the window waits for the SPA to finish saving before closing
    /// anyway. Long enough for a note commit against a local SQLite file, short
    /// enough that nobody reads it as the app refusing to quit.
    /// </summary>
    private static readonly TimeSpan ShutdownGrace = TimeSpan.FromSeconds(3);

    /// <summary>
    /// How long a launch retries against a holder that does not answer. Outlasts the save
    /// grace plus server shutdown of an instance on its way out.
    /// </summary>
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
            // WebView2 otherwise shows a status bubble with the destination URL
            // whenever a link is hovered. The shell is a window, not a browser, and
            // the routes behind it are not something to read off the bottom edge.
            .SetStatusBarEnabled(false)
            // Ctrl+wheel and pinch would zoom the whole page. The canvases that zoom handle the gesture themselves.
            .SetZoomEnabled(false)
            .Center();

        if (OperatingSystem.IsWindows())
        {
            // Keep the WebView2 profile inside Mnemo's data root (which honors
            // MNEMO_DATA_DIR) instead of PhotinoX's default %LOCALAPPDATA%\Photino.
            var userDataFolder = Path.Combine(MnemoAppPaths.GetLocalUserDataRoot(), "webview");
            window.SetUserDataFolder(userDataFolder);
            WebViewSpellcheck.Apply(userDataFolder, server.SpellcheckLanguage, logger);
        }

        WindowChrome.Configure(window, logger);
        if (OperatingSystem.IsMacOS())
        {
            MacWindow.Attach(window, options.DevTools, logger, server.App.Services.GetRequiredService<ILocalizationService>());

            // Cmd+Q, the Dock's Quit and logout all arrive as terminate:, which PhotinoX
            // raises here and, left unanswered, follows with a forced shutdown that skips
            // the closing handler and the save it waits for. Turned into a window close
            // instead, so every way out of the app goes through the same gate. Only the
            // first request closes: a held Cmd+Q repeats, and a repeat reaching the window
            // would read as the impatient second close that skips the save.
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
                    // Already closed: the shutdown this answered is under way.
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

        // Run shows the window and owns the message loop. Calling Show() first would
        // both double-create and, on Windows, trip Run's refusal to move an already
        // initialized window onto the STA thread it spins up.
        app.Run(window);
    }

    /// <summary>
    /// Holds the first close request open long enough for the SPA to save.
    /// </summary>
    /// <remarks>
    /// The handler returns immediately and does the waiting on a background
    /// thread. It runs on the UI thread, and the message loop it would otherwise
    /// block is the same one the WebView needs in order to run the save being
    /// waited for - blocking here would deadlock against the thing it is for.
    /// </remarks>
    private static void AttachShutdownGate(PhotinoWindow window, IServiceProvider services)
    {
        var gate = services.GetRequiredService<ShutdownGate>();
        var events = services.GetRequiredService<IAppEventPublisher>();
        var logger = services.GetRequiredService<ILoggerService>();
        var restart = services.GetRequiredService<AppRestartCoordinator>();

        window.RegisterClosingHandler((_, e) =>
        {
            // Only the first request is held. A second press of the close button
            // means the user is done waiting, and the close we ask for ourselves
            // below arrives through this same handler.
            if (!gate.TryBeginDrain())
                return;

            e.Cancel = true;
            var listeners = events.Publish(new AppEvent(ShutdownGate.EventName, new { graceMs = (int)ShutdownGrace.TotalMilliseconds }));

            _ = Task.Run(async () =>
            {
                var verdict = await gate.WaitForVerdictAsync(ShutdownGrace).ConfigureAwait(false);

                if (verdict == ShutdownVerdict.Cancelled)
                {
                    // Re-armed rather than left claimed: the window is still open, and a
                    // drain that stays spent would let the next close through with no
                    // save and no prompt.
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

        // Kestrel reports the wildcard-normalized form; pin it back to the loopback name.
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
                // Any response at all means the dev server is up.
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
