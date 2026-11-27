using System.Net;
using System.Net.Http;
using System.Text;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using LogLevel = Mnemo.Core.Enums.LogLevel;
using Mnemo.Core.Services;
using Mnemo.Host.Lifecycle;
using Mnemo.Host.Mindmap;
using Mnemo.Host.Notes;
using Mnemo.Host.Tests.Flashcards;
using Mnemo.Host.Tests.Lifecycle;
using Mnemo.Host.Tests.Mindmap;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services;
using Xunit;

namespace Mnemo.Host.Tests.Assets;

/// <summary>
/// A stored SVG is served by more than one route. Each of them has to send the lockdown headers,
/// because a file opened as a page would otherwise run with the host's origin.
/// </summary>
[Collection(DataRootCollection.Name)]
public sealed class StoredSvgServingHttpTests : IAsyncLifetime
{
    private const string Policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:";

    private readonly FlashcardAssetUploadHttpTests.TemporaryDataRoot _root = new();
    private readonly HostInstanceLock _lock;
    private readonly MindmapHostHarness _maps = new();
    private readonly WebApplication _app;
    private readonly string _svgId;
    private HttpClient? _client;

    public StoredSvgServingHttpTests()
    {
        var images = TestImages.Store();
        var svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 4 4\"><rect width=\"4\" height=\"4\"/></svg>";
        using var upload = new MemoryStream(Encoding.UTF8.GetBytes(svg));
        _svgId = images.SaveAsync(upload, ".svg").GetAwaiter().GetResult();

        var logger = new SilentLogger();
        var migrator = new CompleteMigrator();
        _lock = HostInstanceLock.Acquire(Path.Combine(_root.Path, "locks"));

        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Logging.ClearProviders();
        builder.Services.AddSingleton<INoteSidMigrator>(migrator);
        builder.Services.AddSingleton(images);
        builder.Services.AddSingleton(new NoteAssets(
            new SqliteStorageProvider(logger, Path.Combine(_root.Path, "mnemo.db")), migrator, new ImageFileLocks(), logger, _lock));
        builder.Services.AddSingleton(new MindmapAssets(_maps.Store, images));

        _app = builder.Build();
        _app.MapNoteAssets();
        _app.MapMindmapAssets();
    }

    [Theory]
    [InlineData("/api/notes/assets/{0}")]
    [InlineData("/api/mindmaps/assets/{0}")]
    public async Task ASharedSvgIsServedWithTheLockdownHeaders(string route)
    {
        using var response = await Client().GetAsync(string.Format(route, _svgId));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("image/svg+xml", response.Content.Headers.ContentType?.MediaType);
        Assert.Equal(Policy, Assert.Single(response.Headers.GetValues("Content-Security-Policy")));
        Assert.Equal("nosniff", Assert.Single(response.Headers.GetValues("X-Content-Type-Options")));
    }

    [Fact]
    public async Task APngIsServedWithoutThePolicy()
    {
        var png = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef.png";
        Directory.CreateDirectory(MnemoAppPaths.GetImageAssetsDirectory());
        File.WriteAllBytes(Path.Combine(MnemoAppPaths.GetImageAssetsDirectory(), png), [1, 2, 3]);

        using var response = await Client().GetAsync($"/api/mindmaps/assets/{png}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.False(response.Headers.Contains("Content-Security-Policy"));
    }

    private HttpClient Client() => _client ??= _app.GetTestClient();

    public async Task InitializeAsync() => await _app.StartAsync();

    public async Task DisposeAsync()
    {
        try
        {
            _client?.Dispose();
            await _app.StopAsync();
            await _app.DisposeAsync();
            await _maps.DisposeAsync();
            _lock.Dispose();
        }
        finally
        {
            _root.Dispose();
        }
    }

    private sealed class CompleteMigrator : INoteSidMigrator
    {
        public bool IsComplete => true;

        public Task MigrateAsync(CancellationToken cancellationToken = default) => Task.CompletedTask;
    }

    private sealed class SilentLogger : ILoggerService
    {
        public void Log(LogLevel level, string category, string message, Exception? exception = null)
        {
        }
    }
}
