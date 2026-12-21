using System.Net;
using System.Net.Http.Json;
using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Composition;
using Mnemo.Host.Library;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Host.Tests.Lifecycle;
using TemporaryDataRoot = Mnemo.Host.Tests.Flashcards.FlashcardAssetUploadHttpTests.TemporaryDataRoot;

namespace Mnemo.Host.Tests.Library;

[Collection(DataRootCollection.Name)]
public sealed class LibraryTreeEndpointTests
{
    private sealed class Rig : IAsyncDisposable
    {
        private readonly TemporaryDataRoot _root = new();
        private readonly WebApplication _app;

        private Rig(WebApplication app) => _app = app;

        public HttpClient Client { get; private set; } = null!;

        public IServiceProvider Services => _app.Services;

        public static async Task<Rig> StartAsync(IDatabaseStore? databases = null, ILoggerService? logger = null)
        {
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseTestServer();
            builder.Logging.ClearProviders();
            var modules = HostComposition.DiscoverModules(out var failures);
            HostComposition.AddMnemoBackend(builder.Services, modules, logger);
            if (databases is not null)
                builder.Services.AddSingleton(databases);

            var app = builder.Build();
            var rig = new Rig(app);
            await HostComposition.InitializeBackendAsync(app.Services, failures);
            app.MapLibraryTree();
            var trash = app.Services.GetRequiredService<Mnemo.Host.Trash.TrashMaintenance>();
            trash.StartInBackground();
            for (var i = 0; i < 200 && !trash.IsReady; i++)
                await Task.Delay(50);
            await app.StartAsync();
            rig.Client = app.GetTestClient();
            return rig;
        }

        public async ValueTask DisposeAsync()
        {
            Client.Dispose();
            await _app.StopAsync();
            await _app.DisposeAsync();
            _root.Dispose();
        }
    }

    private static async Task<JsonElement> ReadAsync(HttpResponseMessage response)
    {
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return body.RootElement.Clone();
    }

    private static async Task<string> CreateAsync(Rig rig, string name, string? parentId = null, int? order = null)
    {
        var response = await rig.Client.PostAsJsonAsync("/api/library/folders", new { name, parentId, order });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await ReadAsync(response)).GetProperty("id").GetString()!;
    }

    [Fact]
    public async Task Folders_are_created_listed_renamed_and_moved()
    {
        await using var rig = await Rig.StartAsync();

        var biology = await CreateAsync(rig, "Biology");
        var cells = await CreateAsync(rig, "Cells", biology);
        var chemistry = await CreateAsync(rig, "Chemistry");

        var rename = await rig.Client.PutAsJsonAsync($"/api/library/folders/{cells}", new { name = "Cell biology", parentId = chemistry });
        Assert.Equal(HttpStatusCode.NoContent, rename.StatusCode);

        var list = await ReadAsync(await rig.Client.GetAsync("/api/library/folders"));
        var moved = list.EnumerateArray().Single(f => f.GetProperty("id").GetString() == cells);
        Assert.Equal("Cell biology", moved.GetProperty("name").GetString());
        Assert.Equal(chemistry, moved.GetProperty("parentId").GetString());
        Assert.Equal(3, list.GetArrayLength());
    }

    [Fact]
    public async Task A_pure_move_needs_no_name()
    {
        await using var rig = await Rig.StartAsync();
        var a = await CreateAsync(rig, "A");
        var b = await CreateAsync(rig, "B");

        var response = await rig.Client.PutAsJsonAsync($"/api/library/folders/{b}", new { parentId = a });

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var list = await ReadAsync(await rig.Client.GetAsync("/api/library/folders"));
        var moved = list.EnumerateArray().Single(f => f.GetProperty("id").GetString() == b);
        Assert.Equal("B", moved.GetProperty("name").GetString());
        Assert.Equal(a, moved.GetProperty("parentId").GetString());
    }

    [Fact]
    public async Task A_folder_can_be_placed_at_a_position_among_its_siblings()
    {
        await using var rig = await Rig.StartAsync();

        var a = await CreateAsync(rig, "A");
        var b = await CreateAsync(rig, "B");
        var c = await CreateAsync(rig, "C", order: 0);
        await rig.Client.PutAsJsonAsync($"/api/library/folders/{a}", new { name = "A", order = 2 });

        var list = await ReadAsync(await rig.Client.GetAsync("/api/library/folders"));
        var names = list.EnumerateArray().OrderBy(f => f.GetProperty("order").GetInt32()).Select(f => f.GetProperty("name").GetString());
        Assert.Equal(["C", "B", "A"], names);
        Assert.NotEqual(b, c);
    }

    [Fact]
    public async Task Moving_a_folder_inside_its_own_subtree_is_refused()
    {
        await using var rig = await Rig.StartAsync();

        var parent = await CreateAsync(rig, "Parent");
        var child = await CreateAsync(rig, "Child", parent);
        var grandchild = await CreateAsync(rig, "Grandchild", child);

        var response = await rig.Client.PutAsJsonAsync($"/api/library/folders/{parent}", new { name = "Parent", parentId = grandchild });
        var self = await rig.Client.PutAsJsonAsync($"/api/library/folders/{parent}", new { name = "Parent", parentId = parent });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("invalid_parent", (await ReadAsync(response)).GetProperty("error").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, self.StatusCode);
    }

    [Fact]
    public async Task Unknown_folders_and_blank_names_are_refused()
    {
        await using var rig = await Rig.StartAsync();

        var folder = await CreateAsync(rig, "Folder");

        var missing = await rig.Client.PutAsJsonAsync("/api/library/folders/nope", new { name = "X" });
        var blank = await rig.Client.PutAsJsonAsync($"/api/library/folders/{folder}", new { name = "  " });
        var badParent = await rig.Client.PostAsJsonAsync("/api/library/folders", new { name = "X", parentId = "nope" });
        var missingDelete = await rig.Client.DeleteAsync("/api/library/folders/nope");

        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        Assert.Equal("invalid_name", (await ReadAsync(blank)).GetProperty("error").GetString());
        Assert.Equal("unknown_folder", (await ReadAsync(badParent)).GetProperty("error").GetString());
        Assert.Equal(HttpStatusCode.NotFound, missingDelete.StatusCode);
    }

    [Fact]
    public async Task Deleting_a_folder_files_one_library_folder_entry_and_hides_it()
    {
        await using var rig = await Rig.StartAsync();

        var folder = await CreateAsync(rig, "Doomed");
        await CreateAsync(rig, "Inside", folder);

        var response = await rig.Client.DeleteAsync($"/api/library/folders/{folder}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await ReadAsync(response);
        Assert.Equal("library-folder", body.GetProperty("entries")[0].GetProperty("kind").GetString());
        var list = await ReadAsync(await rig.Client.GetAsync("/api/library/folders"));
        Assert.Equal(0, list.GetArrayLength());
    }

    [Fact]
    public async Task Items_list_every_live_note_deck_and_map_with_its_folder()
    {
        await using var rig = await Rig.StartAsync();
        var folder = await CreateAsync(rig, "Shared");

        var notes = rig.Services.GetRequiredService<INoteService>();
        var parent = new Note { NoteId = Guid.NewGuid().ToString(), Title = "Page", FolderId = folder, Emoji = "🧬" };
        var child = new Note { NoteId = Guid.NewGuid().ToString(), Title = "Sub page", FolderId = folder, ParentNoteId = parent.NoteId };
        Assert.True((await notes.SaveNoteAsync(parent)).IsSuccess);
        Assert.True((await notes.SaveNoteAsync(child)).IsSuccess);

        var decks = rig.Services.GetRequiredService<IFlashcardLibraryService>();
        var deck = await decks.CreateDeckAsync("Deck", folder);

        var maps = rig.Services.GetRequiredService<IMindmapService>();
        var map = (await maps.CreateAsync("Map")).Value!;
        Assert.True((await maps.MoveToFolderAsync(map.Id, folder)).IsSuccess);
        var rootMap = (await maps.CreateAsync("Loose map")).Value!;

        var items = await ReadAsync(await rig.Client.GetAsync("/api/library/items"));

        JsonElement Find(string id) => items.EnumerateArray().Single(i => i.GetProperty("id").GetString() == id);
        Assert.Equal(5, items.GetArrayLength());
        Assert.Equal("note", Find(parent.NoteId).GetProperty("kind").GetString());
        Assert.Equal(folder, Find(parent.NoteId).GetProperty("folderId").GetString());
        Assert.Equal(parent.NoteId, Find(child.NoteId).GetProperty("parentNoteId").GetString());
        Assert.Equal("🧬", Find(parent.NoteId).GetProperty("icon").GetString());
        Assert.Equal(JsonValueKind.Null, Find(child.NoteId).GetProperty("icon").ValueKind);
        Assert.Equal(JsonValueKind.Null, Find(deck.Id).GetProperty("icon").ValueKind);
        Assert.Equal(JsonValueKind.Null, Find(map.Id).GetProperty("icon").ValueKind);
        Assert.Equal("deck", Find(deck.Id).GetProperty("kind").GetString());
        Assert.Equal(folder, Find(deck.Id).GetProperty("folderId").GetString());
        Assert.Equal("map", Find(map.Id).GetProperty("kind").GetString());
        Assert.Equal("Map", Find(map.Id).GetProperty("title").GetString());
        Assert.Equal(folder, Find(map.Id).GetProperty("folderId").GetString());
        Assert.Equal(JsonValueKind.Null, Find(rootMap.Id).GetProperty("folderId").ValueKind);
    }

    [Fact]
    public async Task Library_items_name_the_database_of_a_row_note_and_leave_the_field_out_elsewhere()
    {
        await using var rig = await Rig.StartAsync();
        var notes = rig.Services.GetRequiredService<INoteService>();
        var plain = new Note { NoteId = "plain", Title = "Plain" };
        Assert.True((await notes.SaveNoteAsync(plain)).IsSuccess);
        var decks = rig.Services.GetRequiredService<IFlashcardLibraryService>();
        var deck = await decks.CreateDeckAsync("Deck", null);

        var record = new DatabaseRecord(
            "db-1",
            "host",
            DatabaseNames.PlacementPage,
            string.Empty,
            DatabaseSchemaCodec.DecodeProperties("""[{"id":"title","name":"Name","type":"title","config":{}}]"""),
            [],
            default,
            default);
        var host = new Note
        {
            NoteId = "host",
            Title = "Page",
            Blocks = [new Block { Type = BlockType.Database, Payload = new DatabasePayload("db-1"), Spans = [InlineSpan.Plain(string.Empty)] }],
        };
        var created = await rig.Services.GetRequiredService<IDatabaseStore>()
            .CreateAsync(record, host, [new NewRow(new Note { NoteId = "r0", Title = string.Empty })]);
        Assert.True(created.IsSuccess, created.ErrorMessage);

        var items = await ReadAsync(await rig.Client.GetAsync("/api/library/items"));

        JsonElement Find(string id) => items.EnumerateArray().Single(i => i.GetProperty("id").GetString() == id);
        Assert.Equal("db-1", Find("r0").GetProperty("databaseId").GetString());
        Assert.False(Find("host").TryGetProperty("databaseId", out _));
        Assert.Equal("db-1", Find("host").GetProperty("pageDatabaseId").GetString());
        Assert.False(Find("r0").TryGetProperty("pageDatabaseId", out _));
        Assert.False(Find("plain").TryGetProperty("databaseId", out _));
        Assert.False(Find(deck.Id).TryGetProperty("databaseId", out _));
    }

    [Fact]
    public async Task A_database_store_that_throws_still_gives_the_full_item_list_and_logs_a_warning()
    {
        var logger = new Mnemo.Host.Tests.Databases.DatabaseHttpHarness.RecordingLogger();
        var store = DispatchProxy.Create<IDatabaseStore, Mnemo.Host.Tests.Databases.DatabaseListTests.ThrowingStore>();
        await using var rig = await Rig.StartAsync(store, logger);
        var notes = rig.Services.GetRequiredService<INoteService>();
        Assert.True((await notes.SaveNoteAsync(new Note { NoteId = "a", Title = "Secret title" })).IsSuccess);
        Assert.True((await notes.SaveNoteAsync(new Note { NoteId = "b", Title = "B" })).IsSuccess);

        var items = await ReadAsync(await rig.Client.GetAsync("/api/library/items"));

        Assert.Equal(2, items.GetArrayLength());
        Assert.All(items.EnumerateArray(), i => Assert.False(i.TryGetProperty("databaseId", out _)));
        var warning = Assert.Single(logger.Warnings);
        Assert.DoesNotContain("Secret title", warning);
    }
}
