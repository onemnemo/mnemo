using System.Net;
using System.Reflection;
using System.Text;
using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Host.Databases;
using Mnemo.Infrastructure.Services.Databases.Model;
using static Mnemo.Host.Tests.Databases.DatabaseHttp;

namespace Mnemo.Host.Tests.Databases;

/// <summary>
/// The routes behind Delete and Duplicate of a database block and Duplicate of a page. These are <c>/trash</c> and
/// <c>/duplicate</c> on a database and <c>/duplicate</c> on a note.
/// </summary>
public sealed class DatabaseDeleteEndpointTests
{
    private const string Properties = """[{"id":"title","name":"Name","type":"title","config":{}},{"id":"txt11111","name":"Notes","type":"text","config":{}}]""";
    private const string Views = """[{"id":"p8w2n5qr","name":"Table","layout":"table","order":"i","filters":[],"sorts":[],"group":null,"visible":["title"],"widths":{},"openIn":"peek","ownerBlockId":null}]""";

    private static async Task<DatabaseHttpHarness> SeedAsync(Func<ITrashSource, ITrashSource>? wrapTrashSource = null)
    {
        var h = new DatabaseHttpHarness(realTrash: true, wrapTrashSource: wrapTrashSource);
        await h.StartAsync();
        var record = new DatabaseRecord(
            "db-1",
            "host",
            DatabaseNames.PlacementInline,
            "Tasks",
            DatabaseSchemaCodec.DecodeProperties(Properties),
            DatabaseSchemaCodec.DecodeViews(Views),
            default,
            default);
        var created = await h.Databases.CreateAsync(
            record,
            new Note { NoteId = "host", Title = "Page", Blocks = [DatabaseBlock("db-1")] },
            [new NewRow(new Note { NoteId = "r0", Title = "First" }), new NewRow(new Note { NoteId = "r1", Title = "Second" })]);
        Assert.True(created.IsSuccess, created.ErrorMessage);
        return h;
    }

    private static async Task<JsonElement> PostAsync(DatabaseHttpHarness h, string url, string json = "{}", HttpStatusCode expected = HttpStatusCode.OK)
    {
        var response = await h.Client.PostAsync(url, new StringContent(json, Encoding.UTF8, "application/json"));
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expected, $"{(int)response.StatusCode}: {text}");
        using var document = JsonDocument.Parse(text);
        return document.RootElement.Clone();
    }

    private static async Task WriteBodyAsync(DatabaseHttpHarness h, string noteId, params Block[] blocks) =>
        await h.Store.CommitAsync(noteId, blocks, (await h.Notes.GetNoteAsync(noteId))!.Ver, Guid.NewGuid().ToString());

    [Fact]
    public async Task Trashing_a_deleted_database_answers_with_one_batch_that_undo_restores()
    {
        await using var h = await SeedAsync();
        await WriteBodyAsync(h, "host");

        var action = await PostAsync(h, "/api/databases/db-1/trash");

        var entry = Assert.Single(action.GetProperty("entries").EnumerateArray());
        Assert.Equal("Tasks", entry.GetProperty("title").GetString());
        Assert.False(await h.Databases.IsLiveAsync("db-1"));

        var restored = await h.Trash.RestoreBatchAsync(action.GetProperty("batchId").GetString()!);
        Assert.Equal(TrashRestoreOutcome.Restored, Assert.Single(restored).Outcome);
        Assert.True(await h.Databases.IsLiveAsync("db-1"));
        Assert.Equal(["r0", "r1"], (await h.Databases.ListRowsAsync("db-1")).Select(row => row.NoteId));
    }

    [Fact]
    public async Task Trashing_a_database_that_is_still_in_its_note_takes_nothing()
    {
        await using var h = await SeedAsync();

        var action = await PostAsync(h, "/api/databases/db-1/trash");

        Assert.Empty(action.GetProperty("entries").EnumerateArray());
        Assert.True(await h.Databases.IsLiveAsync("db-1"));
        Assert.Equal("unknown_database", (await PostAsync(h, "/api/databases/nope/trash", expected: HttpStatusCode.NotFound)).GetProperty("error").GetString());
    }

    /// <summary>The real trash with a step that runs right before it takes an item.</summary>
    public class TrashWithDelay : DispatchProxy
    {
        private ITrashService _trash = null!;
        private Func<Task> _first = null!;

        public static ITrashService Create(ITrashService trash, Func<Task> first)
        {
            var proxy = Create<ITrashService, TrashWithDelay>();
            ((TrashWithDelay)(object)proxy)._trash = trash;
            ((TrashWithDelay)(object)proxy)._first = first;
            return proxy;
        }

        protected override object? Invoke(MethodInfo? method, object?[]? args) =>
            method!.Name == nameof(ITrashService.DeleteAsync) ? DeleteAsync(args!) : method.Invoke(_trash, args);

        private async Task<TrashAction> DeleteAsync(object?[] args)
        {
            await _first();
            return await _trash.DeleteAsync((IReadOnlyCollection<TrashDeleteRequest>)args[0]!, (CancellationToken)args[1]!);
        }
    }

    [Fact]
    public async Task A_block_put_back_while_the_database_is_on_its_way_to_the_trash_leaves_nothing_there()
    {
        await using var h = await SeedAsync();
        await WriteBodyAsync(h, "host");
        var trash = TrashWithDelay.Create(h.Trash, () => WriteBodyAsync(h, "host", DatabaseBlock("db-1")));

        Assert.Null(await DatabaseTrash.TakeAsync(h.Databases, trash, h.Logger, "db-1"));

        Assert.True(await h.Databases.IsLiveAsync("db-1"));
        Assert.Equal("host", (await h.Databases.GetAsync("db-1"))!.HostNoteId);
        Assert.Equal(2, (await h.Databases.ListRowsAsync("db-1")).Count);
        Assert.Equal(0, await h.Trash.CountAsync());
        Assert.Equal(["host", "r0", "r1"], (await h.Notes.GetAllNoteSummariesAsync()).Select(note => note.NoteId).Order());
    }

    [Fact]
    public async Task A_database_is_taken_on_the_second_try_when_the_trash_fails_once()
    {
        var calls = 0;
        await using var h = await SeedAsync(inner => new FailingTrashSource(inner, () => ++calls == 1));
        await WriteBodyAsync(h, "host");

        var action = await PostAsync(h, "/api/databases/db-1/trash");

        Assert.Single(action.GetProperty("entries").EnumerateArray());
        Assert.False(await h.Databases.IsLiveAsync("db-1"));
        Assert.Contains(h.Logger.Warnings, warning => warning.Contains("db-1", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Duplicating_a_database_answers_the_id_of_a_copy_with_its_own_rows()
    {
        await using var h = await SeedAsync();

        var id = (await PostAsync(h, "/api/databases/db-1/duplicate", """{"hostNoteId":"host"}""")).GetProperty("id").GetString()!;

        Assert.NotEqual("db-1", id);
        Assert.Equal(["First", "Second"], (await h.Databases.ListRowsAsync(id)).Select(row => row.Title));
        Assert.Equal(2, (await h.Databases.ListRowsAsync("db-1")).Count);
    }

    [Theory]
    [InlineData("db-1", "{}", HttpStatusCode.BadRequest, "database_host_required")]
    [InlineData("db-1", """{"hostNoteId":"nope"}""", HttpStatusCode.Conflict, "database_host_unavailable")]
    [InlineData("nope", """{"hostNoteId":"host"}""", HttpStatusCode.NotFound, "unknown_database")]
    public async Task A_copy_with_nowhere_to_go_is_refused(string database, string body, HttpStatusCode status, string code)
    {
        await using var h = await SeedAsync();

        Assert.Equal(code, (await PostAsync(h, $"/api/databases/{database}/duplicate", body, status)).GetProperty("error").GetString());
        Assert.Single(await h.Databases.ListAsync());
    }

    [Fact]
    public async Task Duplicating_a_page_copies_its_database_and_places_the_copy_last()
    {
        await using var h = await SeedAsync();

        var copy = await PostAsync(h, "/api/notes/host/duplicate", """{"title":"Page (copy)"}""");

        var id = copy.GetProperty("id").GetString()!;
        Assert.Equal("Page (copy)", copy.GetProperty("title").GetString());
        var database = Assert.Single(await h.Databases.ListByHostAsync(id));
        Assert.True(await h.Databases.IsLiveAsync(database.Id));
        Assert.Equal(["First", "Second"], (await h.Databases.ListRowsAsync(database.Id)).Select(row => row.Title));
        Assert.True((await h.Notes.GetNoteAsync(id))!.Order > (await h.Notes.GetNoteAsync("host"))!.Order);
    }

    [Fact]
    public async Task Duplicating_a_page_that_is_gone_or_in_the_trash_is_a_404()
    {
        await using var h = await SeedAsync();
        await h.Store.CaptureNoteAsync("host", "entry");

        Assert.Equal("unknown_note", (await PostAsync(h, "/api/notes/host/duplicate", expected: HttpStatusCode.NotFound)).GetProperty("error").GetString());
        Assert.Equal("unknown_note", (await PostAsync(h, "/api/notes/nope/duplicate", expected: HttpStatusCode.NotFound)).GetProperty("error").GetString());
    }

    [Fact]
    public async Task While_sync_is_on_only_copies_that_would_make_a_database_are_refused()
    {
        await using var h = await SeedAsync();
        await h.Notes.SaveNoteAsync(new Note { NoteId = "plain", Title = "Plain" });
        h.SyncState.IsEnabled = true;

        Assert.Equal("databases_sync_on", (await PostAsync(h, "/api/databases/db-1/duplicate", """{"hostNoteId":"host"}""", HttpStatusCode.Forbidden)).GetProperty("error").GetString());
        Assert.Equal("databases_sync_on", (await PostAsync(h, "/api/notes/host/duplicate", expected: HttpStatusCode.Forbidden)).GetProperty("error").GetString());
        Assert.Equal("Plain", (await PostAsync(h, "/api/notes/plain/duplicate")).GetProperty("title").GetString());
        await PostAsync(h, "/api/databases/db-1/rows/r0/duplicate");
    }
}
