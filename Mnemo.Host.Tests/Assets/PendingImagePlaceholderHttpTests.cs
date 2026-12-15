using System.Net;
using System.Net.Http;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using LogLevel = Mnemo.Core.Enums.LogLevel;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Sync;
using Mnemo.Host.Flashcards;
using Mnemo.Host.Lifecycle;
using Mnemo.Host.Mindmap;
using Mnemo.Host.Notes;
using Mnemo.Host.Tests.Flashcards;
using Mnemo.Host.Tests.Lifecycle;
using Mnemo.Host.Tests.Mindmap;
using Mnemo.Host.Web;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Sync.Assets;
using Xunit;

namespace Mnemo.Host.Tests.Assets;

[Collection(DataRootCollection.Name)]
public sealed class PendingImagePlaceholderHttpTests : IAsyncLifetime
{
    private const string Token = "bearer-token";
    private const string Present = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef.png";
    private const string Pending = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210.png";
    private const string Unknown = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png";

    private static readonly string[] Routes = ["/api/notes/assets/", "/api/flashcards/assets/", "/api/mindmaps/assets/"];

    private readonly FlashcardAssetUploadHttpTests.TemporaryDataRoot _root = new();
    private readonly MindmapHostHarness _maps = new();
    private readonly HostInstanceLock _lock;
    private readonly SyncPendingAssets _pending = new();
    private WebApplication? _app;
    private HttpClient? _client;

    public PendingImagePlaceholderHttpTests()
    {
        Directory.CreateDirectory(MnemoAppPaths.GetImageAssetsDirectory());
        File.WriteAllBytes(Path.Combine(MnemoAppPaths.GetImageAssetsDirectory(), Present), [1, 2, 3]);
        _pending.Replace([Pending, Present]);
        _lock = HostInstanceLock.Acquire(Path.Combine(_root.Path, "locks"));
    }

    private async Task<HttpClient> StartAsync(bool registerPending)
    {
        var logger = new SilentLogger();
        var migrator = new CompleteMigrator();
        var images = TestImages.Store();

        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Logging.ClearProviders();
        builder.Services.AddSingleton<INoteSidMigrator>(migrator);
        builder.Services.AddSingleton(images);
        builder.Services.AddSingleton(new NoteAssets(
            new SqliteStorageProvider(logger, Path.Combine(_root.Path, "mnemo.db")), new Mnemo.Infrastructure.Services.Notes.Persistence.NoteCommitStore(logger, Path.Combine(_root.Path, "mnemo.db")), migrator, new ImageFileLocks(), logger, _lock));
        builder.Services.AddSingleton(new MindmapAssets(_maps.Store, images));
        if (registerPending)
            builder.Services.AddSingleton<ISyncPendingAssets>(_pending);

        _app = builder.Build();
        _app.UseApiBearerToken(Token, ImageCookie.Mint(5210));
        _app.MapNoteAssets();
        _app.MapFlashcardAssets();
        _app.MapMindmapAssets();
        await _app.StartAsync();
        _client = _app.GetTestClient();
        return _client;
    }

    private static async Task<HttpResponseMessage> GetAsync(HttpClient client, string path)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        request.Headers.Authorization = new("Bearer", Token);
        return await client.SendAsync(request);
    }

    [Fact]
    public async Task A_pending_image_gets_an_uncached_placeholder_on_every_route()
    {
        var client = await StartAsync(registerPending: true);

        foreach (var route in Routes)
        {
            using var response = await GetAsync(client, route + Pending);

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("image/svg+xml", response.Content.Headers.ContentType?.MediaType);
            Assert.Equal("no-store", response.Headers.NonValidated["Cache-Control"].ToString());
            Assert.StartsWith("<svg", await response.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        }
    }

    [Fact]
    public async Task An_unknown_image_is_still_not_found()
    {
        var client = await StartAsync(registerPending: true);

        foreach (var route in Routes)
        {
            using var response = await GetAsync(client, route + Unknown);
            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        }
    }

    [Fact]
    public async Task An_image_on_disk_is_served_even_while_pending()
    {
        var client = await StartAsync(registerPending: true);

        foreach (var route in Routes)
        {
            using var response = await GetAsync(client, route + Present);

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("image/png", response.Content.Headers.ContentType?.MediaType);
            Assert.Equal(new byte[] { 1, 2, 3 }, await response.Content.ReadAsByteArrayAsync());
        }
    }

    [Fact]
    public async Task A_file_in_an_older_directory_wins_over_the_placeholder()
    {
        Directory.CreateDirectory(MnemoAppPaths.GetNoteAssetsDirectory());
        Directory.CreateDirectory(MnemoAppPaths.GetImagesDirectory());
        File.WriteAllBytes(Path.Combine(MnemoAppPaths.GetNoteAssetsDirectory(), Pending), [4, 5, 6]);
        File.WriteAllBytes(Path.Combine(MnemoAppPaths.GetImagesDirectory(), Pending), [4, 5, 6]);
        var client = await StartAsync(registerPending: true);

        foreach (var route in Routes)
        {
            using var response = await GetAsync(client, route + Pending);

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal(new byte[] { 4, 5, 6 }, await response.Content.ReadAsByteArrayAsync());
        }
    }

    [Fact]
    public async Task Without_sync_registered_a_missing_image_is_not_found()
    {
        var client = await StartAsync(registerPending: false);

        foreach (var route in Routes)
        {
            using var response = await GetAsync(client, route + Pending);
            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        }
    }

    public Task InitializeAsync() => Task.CompletedTask;

    public async Task DisposeAsync()
    {
        try
        {
            _client?.Dispose();
            if (_app is not null)
            {
                await _app.StopAsync();
                await _app.DisposeAsync();
            }
            _lock.Dispose();
            await _maps.DisposeAsync();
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
