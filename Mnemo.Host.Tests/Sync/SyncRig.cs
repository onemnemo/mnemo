using Mnemo.Sync;
using Mnemo.Host.Sync;
using Mnemo.Sync.Engine;
using Mnemo.Sync.Setup;
using Mnemo.Sync.Tests;

namespace Mnemo.Host.Tests.Sync;

/// <summary>
/// The coordinator of one device with its own temporary sync folder over in-memory stores and a fake cloud.
/// </summary>
public sealed class SyncRig : IAsyncDisposable
{
    public const string Passphrase = "a passphrase long enough";

    private readonly bool _ownsDirectory;

    public SyncRig(
        FakeSyncStore remote,
        FakeTimeProvider? time = null,
        string? directory = null,
        ISyncTransport? transport = null,
        bool signedIn = true,
        bool withSecrets = true,
        bool configured = true,
        Func<bool>? anotherInstance = null,
        Func<bool>? restoreUnfinished = null,
        SyncOptions? engine = null,
        ISyncEntityAdapter? extra = null,
        Func<CancellationToken, Task<bool>>? databasesExist = null,
        SyncHints? hints = null)
    {
        Hints = hints ?? new SyncHints();
        _ownsDirectory = directory is null;
        Directory = directory ?? Path.Combine(Path.GetTempPath(), "mnemo-sync-host-" + Guid.NewGuid().ToString("N"));
        Time = time ?? new FakeTimeProvider();
        Transport = transport ?? new FakeSyncTransport(remote);
        Account = new FakeCloudAccount(Transport, Secrets, signedIn);
        Coordinator = new SyncCoordinator(
            new SyncCoordinatorOptions
            {
                SyncDirectory = Directory,
                Secrets = withSecrets ? Secrets : null,
                Account = configured ? Account : null,
                Adapters = () => extra is null ? new ISyncEntityAdapter[] { Rows, Docs } : new[] { Rows, Docs, extra },
                DatabasesExist = databasesExist ?? (_ => Task.FromResult(false)),
                Hints = Hints,
                AnotherInstanceRunning = anotherInstance ?? (() => false),
                RestoreUnfinished = restoreUnfinished ?? (() => false),
                OpenBrowser = uri =>
                {
                    Opened.Add(uri);
                    return Task.CompletedTask;
                },
                SignInPages = () => new("Verbunden.", "Fehlgeschlagen."),
                Link = new SyncLinkOptions(new Mnemo.Sync.Crypto.PassphraseKdf("pbkdf2-sha256", 1000, ""), 1000),
                Engine = engine,
                Backoff = new SyncBackoff(() => 0.5),
            },
            Events,
            Logger,
            Time);
    }

    public string Directory { get; }

    public FakeTimeProvider Time { get; }

    public ISyncTransport Transport { get; }

    public MemorySecretStore Secrets { get; } = new();

    public FakeCloudAccount Account { get; }

    public MemoryAdapter Rows { get; } = new("row", 0);

    public MemoryAdapter Docs { get; } = new("doc", 1, isDoc: true);

    public SyncHints Hints { get; }

    public RecordingEvents Events { get; } = new();

    public SilentLogger Logger { get; } = new();

    public List<Uri> Opened { get; } = new();

    public SyncCoordinator Coordinator { get; }

    public string StatePath => SyncFiles.StatePath(Directory);

    public SyncConfig Config => new SyncConfigStore(Directory).Load();

    public Task StartAsync() => Coordinator.StartAsync(default);

    /// <summary>Waits until no run or command is active and returns the status.</summary>
    public async Task<SyncStatusDto> SettleAsync(TimeSpan? timeout = null)
    {
        var until = DateTime.UtcNow + (timeout ?? TimeSpan.FromSeconds(20));
        var quiet = 0;
        while (DateTime.UtcNow < until)
        {
            quiet = Coordinator.IsQuiet ? quiet + 1 : 0;
            if (quiet >= 3)
                return Coordinator.GetStatus();
            await Task.Delay(10);
        }
        throw new TimeoutException("Sync did not settle: " + Coordinator.GetStatus());
    }

    public async Task<SyncStatusDto> WaitForAsync(Func<SyncStatusDto, bool> condition, TimeSpan? timeout = null)
    {
        var until = DateTime.UtcNow + (timeout ?? TimeSpan.FromSeconds(20));
        while (DateTime.UtcNow < until)
        {
            var status = Coordinator.GetStatus();
            if (condition(status))
                return status;
            await Task.Delay(10);
        }
        throw new TimeoutException("Sync never reached the expected status: " + Coordinator.GetStatus());
    }

    /// <summary>Creates a library and waits for the first run.</summary>
    public async Task<SyncStatusDto> CreateAsync()
    {
        await StartAsync();
        await Coordinator.EnableAsync("create", Passphrase);
        return await SettleAsync();
    }

    /// <summary>Joins the cloud's library and waits for the first run.</summary>
    public async Task<SyncStatusDto> JoinAsync(string passphrase = Passphrase)
    {
        await StartAsync();
        await Coordinator.EnableAsync("join", passphrase);
        return await SettleAsync();
    }

    public async ValueTask DisposeAsync()
    {
        await Coordinator.StopAsync(default);
        await Coordinator.DisposeAsync();
        if (_ownsDirectory && System.IO.Directory.Exists(Directory))
            System.IO.Directory.Delete(Directory, recursive: true);
    }
}
