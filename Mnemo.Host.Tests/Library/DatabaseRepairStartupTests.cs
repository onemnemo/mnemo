using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Composition;
using Mnemo.Host.Tests.Lifecycle;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using TemporaryDataRoot = Mnemo.Host.Tests.Flashcards.FlashcardAssetUploadHttpTests.TemporaryDataRoot;

namespace Mnemo.Host.Tests.Library;

/// <summary>When the database repair starts: after the migrations, never as part of them.</summary>
[Collection(DataRootCollection.Name)]
public sealed class DatabaseRepairStartupTests
{
    private const string FlagKey = "databases_repair_needed";

    [Fact]
    public async Task The_repair_does_not_run_during_backend_initialisation_and_runs_when_started_after_the_migrations()
    {
        using var root = new TemporaryDataRoot();
        var modules = HostComposition.DiscoverModules(out var failures);
        var services = new ServiceCollection();
        HostComposition.AddMnemoBackend(services, modules);
        await using var provider = services.BuildServiceProvider();
        var databases = provider.GetRequiredService<IDatabaseStore>();
        var created = await databases.CreateAsync(
            new DatabaseRecord("db-1", "ignored", DatabaseNames.PlacementPage, "Tasks", [], [], default, default),
            new Note { NoteId = "host", Title = "Host" },
            []);
        Assert.True(created.IsSuccess, created.ErrorMessage);
        var storage = provider.GetRequiredService<IStorageProvider>();
        await storage.SaveAsync(FlagKey, true);

        await HostComposition.InitializeBackendAsync(provider, failures);

        Assert.True(provider.GetRequiredService<ILibraryMigrator>().IsReady);
        Assert.True(provider.GetRequiredService<INoteSidMigrator>().IsComplete);
        Assert.True((await storage.LoadAsync<object>(FlagKey)).IsSuccess);

        var repair = HostComposition.StartDatabaseRepair(provider);

        Assert.NotNull(repair);
        await repair;
        Assert.False((await storage.LoadAsync<object>(FlagKey)).IsSuccess);
    }

    [Fact]
    public async Task The_repair_is_not_started_while_the_folder_migration_is_outstanding()
    {
        using var root = new TemporaryDataRoot();
        var modules = HostComposition.DiscoverModules(out var failures);
        var services = new ServiceCollection();
        HostComposition.AddMnemoBackend(services, modules);
        await using var provider = services.BuildServiceProvider();
        var storage = provider.GetRequiredService<IStorageProvider>();
        await storage.SaveAsync("note_folders_index", new List<string> { "bad" });
        await storage.SaveAsync("note_folder_bad", "not a folder");
        await HostComposition.InitializeBackendAsync(provider, failures);
        Assert.False(provider.GetRequiredService<ILibraryMigrator>().IsReady);

        Assert.Null(HostComposition.StartDatabaseRepair(provider));
    }
}
