using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Mnemo.Core.Services;
using Mnemo.Host.Library;

namespace Mnemo.Host.Tests.Library;

public sealed class LibraryReadyTests
{
    private static async Task<HttpStatusCode> GetAsync(ILibraryMigrator? migrator)
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Logging.ClearProviders();
        if (migrator is not null)
            builder.Services.AddSingleton(migrator);

        await using var app = builder.Build();
        app.MapGet("/folders", () => Results.Ok()).RequireLibraryReady();
        await app.StartAsync();

        using var client = app.GetTestClient();
        var response = await client.GetAsync("/folders");
        await app.StopAsync();
        return response.StatusCode;
    }

    [Fact]
    public async Task A_folder_route_answers_503_until_the_migration_is_ready()
    {
        Assert.Equal(HttpStatusCode.ServiceUnavailable, await GetAsync(new StubMigrator(ready: false)));
    }

    [Fact]
    public async Task A_folder_route_answers_once_the_migration_is_ready()
    {
        Assert.Equal(HttpStatusCode.OK, await GetAsync(new StubMigrator(ready: true)));
    }

    [Fact]
    public async Task The_trash_does_not_start_while_the_migration_is_outstanding()
    {
        var services = new ServiceCollection().AddSingleton<ILibraryMigrator>(new StubMigrator(ready: false)).BuildServiceProvider();
        using var maintenance = new Mnemo.Host.Trash.TrashMaintenance(services, new QuietLogger());

        maintenance.StartInBackground();
        await Task.Delay(100);

        Assert.False(maintenance.IsReady);
    }

    private sealed class QuietLogger : ILoggerService
    {
        public void Log(Mnemo.Core.Enums.LogLevel level, string category, string message, Exception? exception = null)
        {
        }
    }

    private sealed class StubMigrator(bool ready) : ILibraryMigrator
    {
        public bool IsReady { get; } = ready;

        public string? FailureMessage => null;

        public string? SnapshotPath => null;

        public Task MigrateAsync(CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}
