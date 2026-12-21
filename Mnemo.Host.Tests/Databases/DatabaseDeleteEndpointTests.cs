using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Text;
using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Host.Databases;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Xunit;

namespace Mnemo.Host.Tests.Databases;

/// <summary>
/// The route behind Delete of a database block, <c>/trash</c> on a database.
/// </summary>
public sealed class DatabaseDeleteEndpointTests
{
    private const string Properties = """[{"id":"title","name":"Name","type":"title","config":{}},{"id":"txt11111","name":"Notes","type":"text","config":{}}]""";
    private const string Views = """[{"id":"p8w2n5qr","name":"Table","layout":"table","order":"i","filters":[],"sorts":[],"group":null,"visible":["title"],"widths":{},"openIn":"peek","ownerBlockId":null}]""";

    private static Block DatabaseBlock(string id) => new()
    {
        Type = BlockType.Database,
        Payload = new DatabasePayload(id),
        Spans = [InlineSpan.Plain(string.Empty)],
    };

    private static async Task<DatabaseHttpHarness> SeedAsync()
    {
        var h = new DatabaseHttpHarness(realTrash: true);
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

    // ---- Trash ---------------------------------------------------------------------------------------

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

    /// <summary>The real trash, with something done right before it takes an item.</summary>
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

        Assert.Null(await DatabaseTrash.TakeAsync(h.Databases, trash, "db-1"));

        Assert.True(await h.Databases.IsLiveAsync("db-1"));
        Assert.Equal("host", (await h.Databases.GetAsync("db-1"))!.HostNoteId);
        Assert.Equal(2, (await h.Databases.ListRowsAsync("db-1")).Count);
        Assert.Equal(0, await h.Trash.CountAsync());
        Assert.Equal(["host", "r0", "r1"], (await h.Notes.GetAllNoteSummariesAsync()).Select(note => note.NoteId).Order());
    }
}
