using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Composition;
using Mnemo.Host.Databases;
using Mnemo.Host.Tests.Lifecycle;
using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using TemporaryDataRoot = Mnemo.Host.Tests.Flashcards.FlashcardAssetUploadHttpTests.TemporaryDataRoot;

namespace Mnemo.Host.Tests.Library;

/// <summary>The database repair starts after the migrations and is not part of them.</summary>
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
    public async Task Databases_an_earlier_run_left_without_a_block_go_to_the_trash_after_the_repair()
    {
        using var root = new TemporaryDataRoot();
        var modules = HostComposition.DiscoverModules(out var failures);
        var services = new ServiceCollection();
        HostComposition.AddMnemoBackend(services, modules);
        await using var provider = services.BuildServiceProvider();
        await HostComposition.InitializeBackendAsync(provider, failures);
        var databases = provider.GetRequiredService<IDatabaseStore>();
        async Task AddAsync(string id, params Block[] body)
        {
            var created = await databases.CreateAsync(
                new DatabaseRecord(id, "ignored", DatabaseNames.PlacementInline, id, [], [], default, default),
                new Note { NoteId = "host-" + id, Title = "Host", Blocks = [.. body] },
                [new NewRow(new Note { NoteId = "row-" + id, Title = "Row" })]);
            Assert.True(created.IsSuccess, created.ErrorMessage);
        }

        await AddAsync("dropped");
        await AddAsync("shown", new Block { Type = BlockType.Database, Payload = new DatabasePayload("shown"), Spans = [InlineSpan.Plain(string.Empty)] });
        await Task.Delay(5);
        var startedAt = DateTimeOffset.UtcNow;
        await Task.Delay(5);
        await AddAsync("new");
        provider.GetRequiredService<TrashMaintenance>().StartInBackground();

        await DatabaseTrash.SweepAsync(provider, HostComposition.StartDatabaseRepair(provider)!, startedAt, CancellationToken.None);

        var held = await provider.GetRequiredService<INoteTrashStore>().HeldNoteIdsAsync();
        Assert.Equal([(await databases.GetAsync("dropped"))!.HostNoteId], held.Keys);
        Assert.True(await databases.IsLiveAsync("shown"));
        Assert.Equal("host-new", (await databases.GetAsync("new"))!.HostNoteId);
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

    [Fact]
    public async Task A_database_nothing_was_put_in_is_removed_after_the_repair_when_no_page_has_its_block()
    {
        using var root = new TemporaryDataRoot();
        var modules = HostComposition.DiscoverModules(out var failures);
        var services = new ServiceCollection();
        HostComposition.AddMnemoBackend(services, modules);
        await using var provider = services.BuildServiceProvider();
        await HostComposition.InitializeBackendAsync(provider, failures);
        var databases = provider.GetRequiredService<IDatabaseStore>();
        async Task AddAsync(string id)
        {
            var created = await databases.CreateAsync(
                new DatabaseRecord(id, "ignored", DatabaseNames.PlacementInline, string.Empty, [], [], default, default),
                new Note { NoteId = "host-" + id, Title = "Host" },
                [new NewRow(new Note { NoteId = "row-" + id, Title = string.Empty })]);
            Assert.True(created.IsSuccess, created.ErrorMessage);
        }

        await AddAsync("dropped");
        await Task.Delay(5);
        var startedAt = DateTimeOffset.UtcNow;
        await Task.Delay(5);
        await AddAsync("new");
        provider.GetRequiredService<TrashMaintenance>().StartInBackground();

        await DatabaseTrash.SweepAsync(provider, HostComposition.StartDatabaseRepair(provider)!, startedAt, CancellationToken.None);

        Assert.Equal(["new"], (await databases.ListAsync()).Select(database => database.Id));
        var notes = (await provider.GetRequiredService<INoteService>().GetAllNoteSummariesAsync()).Select(note => note.NoteId);
        Assert.Equal(["host-dropped", "host-new", "row-new"], notes.Order(StringComparer.Ordinal));
        Assert.Empty(await provider.GetRequiredService<INoteTrashStore>().HeldNoteIdsAsync());
    }
}
