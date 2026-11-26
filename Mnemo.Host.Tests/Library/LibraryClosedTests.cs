using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Composition;
using Mnemo.Host.Flashcards;
using Mnemo.Host.Tests.Flashcards;
using Mnemo.Host.Tests.Lifecycle;
using TemporaryDataRoot = Mnemo.Host.Tests.Flashcards.FlashcardAssetUploadHttpTests.TemporaryDataRoot;

namespace Mnemo.Host.Tests.Library;

/// <summary>What the app does while the folder migration is outstanding or has failed.</summary>
[Collection(DataRootCollection.Name)]
public sealed class LibraryClosedTests
{
    [Fact]
    public async Task A_failed_folder_migration_keeps_notes_and_the_trash_closed_at_startup()
    {
        using var root = new TemporaryDataRoot();
        var modules = HostComposition.DiscoverModules(out var failures);
        var services = new ServiceCollection();
        HostComposition.AddMnemoBackend(services, modules);
        await using var provider = services.BuildServiceProvider();

        // A note folder row that is not an object stops the move rather than being skipped.
        var storage = provider.GetRequiredService<IStorageProvider>();
        await storage.SaveAsync("note_folders_index", new List<string> { "bad" });
        await storage.SaveAsync("note_folder_bad", "not a folder");

        await HostComposition.InitializeBackendAsync(provider, failures);

        var library = provider.GetRequiredService<ILibraryMigrator>();
        Assert.False(library.IsReady);
        Assert.Contains("bad", library.FailureMessage);
        Assert.False(provider.GetRequiredService<INoteSidMigrator>().IsComplete);
    }

    [Fact]
    public async Task Deck_routes_answer_503_with_the_reason_and_the_snapshot_while_the_migration_is_closed()
    {
        await using var harness = new FlashcardHttpHarness(new FailedMigrator());
        await harness.StartAsync();

        var list = await harness.Client.GetAsync("/api/decks");
        var move = await harness.Client.PostAsJsonAsync("/api/decks/d1/move", new { FolderId = (string?)null, SortOrder = 0 });

        Assert.Equal(HttpStatusCode.ServiceUnavailable, list.StatusCode);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, move.StatusCode);
        using var body = JsonDocument.Parse(await list.Content.ReadAsStringAsync());
        Assert.Equal("library_migration_failed", body.RootElement.GetProperty("error").GetString());
        Assert.Contains("boom", body.RootElement.GetProperty("message").GetString());
        Assert.Equal("boom", body.RootElement.GetProperty("failure").GetString());
        Assert.Equal(@"C:\backups\mnemo-pre-library.db", body.RootElement.GetProperty("snapshotPath").GetString());
    }

    [Fact]
    public async Task Deck_routes_answer_library_migrating_while_the_migration_is_still_running()
    {
        await using var harness = new FlashcardHttpHarness(new FailedMigrator(failure: null));
        await harness.StartAsync();

        var list = await harness.Client.GetAsync("/api/decks");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, list.StatusCode);
        using var body = JsonDocument.Parse(await list.Content.ReadAsStringAsync());
        Assert.Equal("library_migrating", body.RootElement.GetProperty("error").GetString());
    }

    private sealed class FailedMigrator(string? failure = "boom") : ILibraryMigrator
    {
        public bool IsReady => false;

        public string? FailureMessage => failure;

        public string? SnapshotPath => @"C:\backups\mnemo-pre-library.db";

        public Task MigrateAsync(CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}
