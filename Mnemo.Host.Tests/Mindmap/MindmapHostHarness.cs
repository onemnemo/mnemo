using Mnemo.Core.Enums;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Mindmap;
using Mnemo.Infrastructure.Services.Mindmap.Layout;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;

namespace Mnemo.Host.Tests.Mindmap;

internal sealed class MindmapHostHarness : IAsyncDisposable
{
    private readonly string _dbPath;
    private readonly MindmapStore _store;

    public MindmapDocumentService Service { get; }

    public MindmapStore Store => _store;

    public MindmapLayoutService Layout { get; }

    public string DatabasePath => _dbPath;

    public MindmapHostHarness()
    {
        _dbPath = Path.Combine(Path.GetTempPath(), $"mnemo_host_mm_{Guid.NewGuid():N}.db");
        _store = new MindmapStore(new SilentLogger(), _dbPath);
        Service = new MindmapDocumentService(_store, new SilentLogger());
        Layout = new MindmapLayoutService(
            [
                new BalancedLayoutProvider(),
                new TreeRightLayoutProvider(),
                new TreeDownLayoutProvider(),
                new RadialLayoutProvider(),
                new TimelineLayoutProvider(),
                new FreeLayoutProvider(),
            ],
            new SilentLogger());
    }

    public async ValueTask DisposeAsync()
    {
        await _store.DisposeAsync();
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
