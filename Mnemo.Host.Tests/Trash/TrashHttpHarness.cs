using System.Net.Http;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Services.Trash;
using LogLevel = Mnemo.Core.Enums.LogLevel;

namespace Mnemo.Host.Tests.Trash;

internal sealed class TrashHttpHarness : IAsyncDisposable
{
    public const string NoteKind = "note";

    private readonly string _dbPath;
    private readonly WebApplication _app;
    private HttpClient? _client;
    private bool _started;

    public TrashHttpHarness()
    {
        _dbPath = Path.Combine(Path.GetTempPath(), $"mnemo_host_trash_{Guid.NewGuid():N}.db");

        var logger = new SilentLogger();
        Database = new TrashDatabase(logger, _dbPath);
        Store = new TrashStore(Database);
        Notes = new FakeHostTrashSource(NoteKind);

        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Logging.ClearProviders();

        builder.Services.AddSingleton<ILoggerService>(logger);
        builder.Services.AddSingleton(Database);
        builder.Services.AddSingleton<ITrashStore>(Store);
        builder.Services.AddSingleton<IAssetCleanupStore>(new AssetCleanupStore(Database));
        builder.Services.AddSingleton(new TrashSourceRegistry([Notes]));
        builder.Services.AddSingleton<TrashMaintenance>();
        builder.Services.AddSingleton<ITrashMaintenance>(sp => sp.GetRequiredService<TrashMaintenance>());
        builder.Services.AddSingleton<AssetCleanupWorker>();
        builder.Services.AddSingleton<ITrashService>(sp => new TrashService(
            sp.GetRequiredService<ITrashStore>(),
            sp.GetRequiredService<TrashSourceRegistry>(),
            sp.GetRequiredService<ILoggerService>(),
            sp.GetRequiredService<ITrashMaintenance>()));

        _app = builder.Build();
        _app.MapTrash();
    }

    public TrashDatabase Database { get; }

    public TrashStore Store { get; }

    public FakeHostTrashSource Notes { get; }

    public ITrashService Service => _app.Services.GetRequiredService<ITrashService>();

    public HttpClient Client => _client ?? throw new InvalidOperationException(
        "Call StartAsync before using Client.");

    public async Task StartAsync(bool reconciled = true)
    {
        if (!_started)
        {
            await _app.StartAsync().ConfigureAwait(false);
            _started = true;
            _client = _app.GetTestClient();
        }

        if (!reconciled)
            return;

        await TrashStartup.StartAsync(_app.Services.GetRequiredService<TrashMaintenance>(), Database)
            .ConfigureAwait(false);
    }

    public Task<TrashAction> DeleteAsync(params string[] itemIds) =>
        Service.DeleteAsync(itemIds.Select(id => new TrashDeleteRequest(NoteKind, id)).ToList());

    public async ValueTask DisposeAsync()
    {
        _client?.Dispose();
        if (_started)
            await _app.StopAsync().ConfigureAwait(false);
        await _app.DisposeAsync().ConfigureAwait(false);
        await Database.DisposeAsync().ConfigureAwait(false);

        foreach (var suffix in new[] { "", "-wal", "-shm" })
        {
            try { File.Delete(_dbPath + suffix); }
            catch { }
        }
    }

    private sealed class SilentLogger : ILoggerService
    {
        public void Log(LogLevel level, string category, string message, Exception? exception = null)
        {
        }
    }
}
