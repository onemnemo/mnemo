using System.Collections.Concurrent;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Mnemo.Core.Identity;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Host.Databases;
using Mnemo.Host.Notes;
using Mnemo.Host.Trash;
using Mnemo.Host.Tests.Trash;
using Mnemo.Host.Tests.Proofing;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Notes.Trash;
using Mnemo.Infrastructure.Services.Trash;
using Mnemo.Sync.Setup;
using LogLevel = Mnemo.Core.Enums.LogLevel;

namespace Mnemo.Host.Tests.Databases;

/// <summary>
/// The database and note routes over a real commit store and database store on a throwaway file. They are mapped
/// through TestServer so a request runs the production handler, its model binding and the migration gate. The note
/// delete route needs a trash coordinator to resolve at startup. Nothing here calls it so it gets one that refuses
/// every call. A test holds a note in the trash through <see cref="Store"/>.
/// </summary>
internal sealed class DatabaseHttpHarness : IAsyncDisposable
{
    private readonly string _directory;
    private readonly WebApplication _app;
    private bool _started;
    private HttpClient? _client;

    /// <param name="settings">The settings the host reads. Default is empty.</param>
    /// <param name="storedSync">Reads the sync flag through the production seam from a config file in the harness
    /// folder instead of the in-memory <see cref="SyncState"/>.</param>
    /// <param name="realTrash">Wires the real trash service over the note store and a throwaway trash file and opens
    /// it on <see cref="StartAsync"/>. A route that trashes notes can then run. When off every trash call
    /// throws.</param>
    /// <param name="databases">The database store the routes use. Defaults to a real one on the harness file.</param>
    /// <param name="wrapTrashSource">Wraps the note trash source to force a failure. Only with
    /// <paramref name="realTrash"/>.</param>
    /// <param name="initialize">Whether <see cref="StartAsync"/> initializes the default database store
    /// first.</param>
    /// <param name="library">The folder migrator the routes ask. The default is none and that leaves them
    /// open.</param>
    public DatabaseHttpHarness(bool storedSync = false, ProofingHttpHarness.MemorySettings? settings = null, bool realTrash = false, IDatabaseStore? databases = null, bool initialize = true, Func<ITrashSource, ITrashSource>? wrapTrashSource = null, ILibraryMigrator? library = null)
    {
        _initialize = initialize;
        _directory = Path.Combine(Path.GetTempPath(), "mnemo-host-databases", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(_directory);
        var databasePath = Path.Combine(_directory, "mnemo.db");
        DatabasePath = databasePath;

        var storage = new SqliteStorageProvider(Logger, databasePath);
        Store = new NoteCommitStore(Logger, databasePath);
        Notes = new NoteService(storage, Store, Store, Store);
        Databases = new DatabaseStore(Store, Logger);
        var routed = databases ?? Databases;
        var folders = new NoteFolderService(new LibraryStore(Logger, databasePath));
        Migrator = new NoteSidMigrator(storage, Notes, Store, Logger, databasePath);

        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Logging.ClearProviders();

        builder.Services.AddSingleton<ILoggerService>(Logger);
        builder.Services.AddSingleton<INoteService>(Notes);
        builder.Services.AddSingleton<INoteFolderService>(folders);
        builder.Services.AddSingleton<INoteCommitStore>(Store);
        builder.Services.AddSingleton<INoteTrashStore>(Store);
        builder.Services.AddSingleton<IDatabaseStore>(routed);
        builder.Services.AddSingleton(new SidGenerator(length => _ids?.Dequeue() ?? _random.Next(new HashSet<string>(), length)));
        builder.Services.AddSingleton<INoteSidMigrator>(Migrator);
        if (library is not null)
            builder.Services.AddSingleton(library);
        if (realTrash)
        {
            TrashDatabase = new TrashDatabase(Logger, Path.Combine(_directory, "trash.db"));
            builder.Services.AddSingleton(TrashDatabase);
            builder.Services.AddSingleton<ITrashStore>(new TrashStore(TrashDatabase));
            builder.Services.AddSingleton<IAssetCleanupStore>(new AssetCleanupStore(TrashDatabase));
            builder.Services.AddSingleton(new TrashSourceRegistry([wrapTrashSource is null ? new NoteTrashSource(Store) : wrapTrashSource(new NoteTrashSource(Store))]));
            builder.Services.AddSingleton<TrashMaintenance>();
            builder.Services.AddSingleton<ITrashMaintenance>(sp => sp.GetRequiredService<TrashMaintenance>());
            builder.Services.AddSingleton<AssetCleanupWorker>();
            builder.Services.AddSingleton<ITrashService>(sp => new TrashService(
                sp.GetRequiredService<ITrashStore>(),
                sp.GetRequiredService<TrashSourceRegistry>(),
                sp.GetRequiredService<ILoggerService>(),
                sp.GetRequiredService<ITrashMaintenance>()));
        }
        else
        {
            builder.Services.AddSingleton<ITrashService>(new UnreachableTrashService());
        }

        Settings = settings ?? new ProofingHttpHarness.MemorySettings();
        builder.Services.AddSingleton<ISettingsService>(Settings);
        SyncStore = new SyncConfigStore(Path.Combine(_directory, "sync"));
        if (storedSync)
            builder.Services.AddSingleton<ISyncEnabled>(new StoredSyncEnabled(SyncStore));
        else
            builder.Services.AddSingleton<ISyncEnabled>(SyncState);

        builder.Services.AddSingleton<CsvImportRuns>();
        builder.Services.AddSingleton<Mnemo.Host.Events.IAppEventPublisher>(Events);

        _app = builder.Build();
        _app.MapNotes();
        _app.MapDatabases();
    }

    private readonly bool _initialize;
    private readonly SidGenerator _random = new();
    private Queue<string>? _ids;

    /// <summary>Makes the schema routes try these ids in order until disposed. Running out of them throws.</summary>
    public IDisposable UseIds(params string[] ids)
    {
        _ids = new Queue<string>(ids);
        return new RandomIds(this);
    }

    private sealed class RandomIds(DatabaseHttpHarness harness) : IDisposable
    {
        public void Dispose() => harness._ids = null;
    }

    public string DatabasePath { get; }

    /// <summary>The trash file when the harness was built with <c>realTrash</c>.</summary>
    public TrashDatabase? TrashDatabase { get; }

    /// <summary>The real trash service when the harness was built with <c>realTrash</c>.</summary>
    public ITrashService Trash => _app.Services.GetRequiredService<ITrashService>();

    /// <summary>The settings the host reads.</summary>
    public ProofingHttpHarness.MemorySettings Settings { get; }

    /// <summary>What the creation gate sees of sync. Starts off.</summary>
    public FakeSyncEnabled SyncState { get; } = new();

    public RecordingEvents Events { get; } = new();

    /// <summary>The stored sync configuration the production seam reads when <c>storedSync</c> is set.</summary>
    public SyncConfigStore SyncStore { get; }

    public RecordingLogger Logger { get; } = new();

    public NoteCommitStore Store { get; }

    public NoteService Notes { get; }

    public DatabaseStore Databases { get; }

    public NoteSidMigrator Migrator { get; }

    /// <summary>Every mapped route.</summary>
    public IReadOnlyList<RouteEndpoint> Routes => [.. _app.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>()];

    public HttpClient Client => _client ?? throw new InvalidOperationException(
        "Call StartAsync before using Client.");

    /// <summary>
    /// Starts the application and, unless a test wants the routes still closed, runs the sid
    /// migration that opens them.
    /// </summary>
    public async Task StartAsync(bool migrated = true)
    {
        if (!_started)
        {
            if (_initialize)
                await Databases.InitializeAsync().ConfigureAwait(false);
            await _app.StartAsync().ConfigureAwait(false);
            _started = true;
            _client = _app.GetTestClient();
            if (TrashDatabase is not null)
                await TrashStartup.StartAsync(_app.Services.GetRequiredService<TrashMaintenance>(), TrashDatabase).ConfigureAwait(false);
        }

        if (migrated)
            await Migrator.MigrateAsync().ConfigureAwait(false);
    }

    public async ValueTask DisposeAsync()
    {
        _client?.Dispose();
        if (_started)
            await _app.StopAsync().ConfigureAwait(false);
        await _app.DisposeAsync().ConfigureAwait(false);
        await Store.DisposeAsync().ConfigureAwait(false);
        if (TrashDatabase is not null)
            await TrashDatabase.DisposeAsync().ConfigureAwait(false);

        try
        {
            Directory.Delete(_directory, recursive: true);
        }
        catch (IOException)
        {
            // A scratch directory that outlives the test run does not fail the test.
        }
    }

    internal sealed class RecordingLogger : ILoggerService
    {
        private readonly ConcurrentQueue<string> _errors = new();
        private readonly ConcurrentQueue<string> _warnings = new();

        public IReadOnlyList<string> Errors => [.. _errors];

        public IReadOnlyList<string> Warnings => [.. _warnings];

        public void Log(LogLevel level, string category, string message, Exception? exception = null)
        {
            if (level >= LogLevel.Error)
                _errors.Enqueue($"{category}: {message} {exception}");
            else if (level == LogLevel.Warning)
                _warnings.Enqueue($"{category}: {message}");
        }
    }

    internal sealed class FakeSyncEnabled : ISyncEnabled
    {
        public bool IsEnabled { get; set; }
    }

    private sealed class UnreachableTrashService : ITrashService
    {
        public IReadOnlyCollection<string> RegisteredKinds => throw Unreachable();

        public Task<TrashAction> DeleteAsync(IReadOnlyCollection<TrashDeleteRequest> items, CancellationToken cancellationToken = default) => throw Unreachable();

        public Task<TrashPage> ListAsync(TrashListQuery query, CancellationToken cancellationToken = default) => throw Unreachable();

        public Task<int> CountAsync(CancellationToken cancellationToken = default) => throw Unreachable();

        public Task<IReadOnlyDictionary<string, int>> CountByKindAsync(CancellationToken cancellationToken = default) => throw Unreachable();

        public Task<IReadOnlyList<TrashRestoreResult>> RestoreAsync(IReadOnlyCollection<string> entryIds, TrashRestoreTarget? target = null, CancellationToken cancellationToken = default) => throw Unreachable();

        public Task<IReadOnlyList<TrashRestoreResult>> RestoreBatchAsync(string batchId, CancellationToken cancellationToken = default) => throw Unreachable();

        public Task<TrashPurgeResult> PurgeAsync(string entryId, CancellationToken cancellationToken = default) => throw Unreachable();

        public Task<TrashEmptyResult> EmptyAsync(CancellationToken cancellationToken = default) => throw Unreachable();

        public Task<int> SweepExpiredAsync(CancellationToken cancellationToken = default) => throw Unreachable();

        public Task ReconcileAsync(CancellationToken cancellationToken = default) => throw Unreachable();

        private static NotSupportedException Unreachable() =>
            new("The database harness maps no trash behaviour.");
    }
}

/// <summary>Keeps every published event so a test can read the progress an import sent.</summary>
internal sealed class RecordingEvents : Mnemo.Host.Events.IAppEventPublisher
{
    private readonly ConcurrentQueue<Mnemo.Host.Events.AppEvent> _events = new();

    public IReadOnlyList<Mnemo.Host.Events.AppEvent> Published => [.. _events];

    /// <summary>Runs for each event as it is published, on the publisher's thread.</summary>
    public Action<Mnemo.Host.Events.AppEvent>? OnPublish { get; set; }

    public int Publish(Mnemo.Host.Events.AppEvent evt)
    {
        _events.Enqueue(evt);
        OnPublish?.Invoke(evt);
        return 1;
    }
}

/// <summary>The note trash source with a prepare step that fails when told to.</summary>
internal sealed class FailingTrashSource(ITrashSource inner, Func<bool> fail) : ITrashSource
{
    public string Kind => inner.Kind;

    public Task<TrashSnapshot?> PrepareAsync(string itemId, CancellationToken cancellationToken = default) =>
        fail() ? throw new InvalidOperationException("forced") : inner.PrepareAsync(itemId, cancellationToken);

    public Task<TrashSnapshot?> CaptureAsync(string itemId, string entryId, CancellationToken cancellationToken = default) => inner.CaptureAsync(itemId, entryId, cancellationToken);

    public Task<TrashRestore> RestoreAsync(string entryId, TrashRestoreTarget? target = null, CancellationToken cancellationToken = default) => inner.RestoreAsync(entryId, target, cancellationToken);

    public Task<TrashPurge> PurgeAsync(string entryId, CancellationToken cancellationToken = default) => inner.PurgeAsync(entryId, cancellationToken);

    public Task<bool> HoldsAsync(string entryId, CancellationToken cancellationToken = default) => inner.HoldsAsync(entryId, cancellationToken);

    public Task<IReadOnlyCollection<string>> HeldEntryIdsAsync(CancellationToken cancellationToken = default) => inner.HeldEntryIdsAsync(cancellationToken);

    public Task ReleaseAsync(IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken = default) => inner.ReleaseAsync(entryIds, cancellationToken);
}
