using System.Diagnostics;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Notes.Trash;
using Xunit;
using Xunit.Abstractions;

namespace Mnemo.Host.Tests.Databases;

/// <summary>
/// <c>POST /api/databases/{id}/rows/trash</c> over a real note store, database store and trash service:
/// one Undo batch for the rows, each refusal, the rows it skips, and a timed run at the cap.
/// </summary>
public sealed class DatabaseRowTrashTests(ITestOutputHelper output)
{
    private const string Properties = """[{"id":"title","name":"Name","type":"title","config":{}}]""";
    private const string Views = """[{"id":"p8w2n5qr","name":"Table","layout":"table","order":"i","filters":[],"sorts":[],"group":null,"visible":["title"],"widths":{},"openIn":"peek","ownerBlockId":null}]""";

    private static Block DatabaseBlock(string id) => new()
    {
        Type = BlockType.Database,
        Payload = new DatabasePayload(id),
        Spans = [InlineSpan.Plain(string.Empty)],
    };

    private static DatabaseRecord Record(string id, string host) => new(
        id,
        host,
        DatabaseNames.PlacementPage,
        string.Empty,
        DatabaseSchemaCodec.DecodeProperties(Properties),
        DatabaseSchemaCodec.DecodeViews(Views),
        default,
        default);

    private static async Task<DatabaseHttpHarness> SeedAsync(int rows = 3)
    {
        var h = new DatabaseHttpHarness(realTrash: true);
        await h.StartAsync();
        await AddDatabaseAsync(h, "db-1", "host", rows, "r");
        return h;
    }

    private static async Task AddDatabaseAsync(DatabaseHttpHarness h, string id, string host, int rows, string prefix)
    {
        var created = await h.Databases.CreateAsync(
            Record(id, host),
            new Note { NoteId = host, Title = "Page", Blocks = [DatabaseBlock(id)] },
            [.. Enumerable.Range(0, rows).Select(i => new NewRow(new Note { NoteId = $"{prefix}{i}", Title = string.Empty }))]);
        Assert.True(created.IsSuccess, created.ErrorMessage);
    }

    private static Task<HttpResponseMessage> PostAsync(DatabaseHttpHarness h, string databaseId, string json) =>
        h.Client.PostAsync($"/api/databases/{databaseId}/rows/trash", new StringContent(json, Encoding.UTF8, "application/json"));

    private static string Ids(IEnumerable<string> ids) => $$"""{"noteIds":{{JsonSerializer.Serialize(ids)}}}""";

    private static async Task<JsonElement> ReadAsync(HttpResponseMessage response, HttpStatusCode expected = HttpStatusCode.OK)
    {
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expected, $"{(int)response.StatusCode}: {text}");
        using var document = JsonDocument.Parse(text);
        return document.RootElement.Clone();
    }

    private static async Task AssertErrorAsync(HttpResponseMessage response, HttpStatusCode status, string code, string? mention = null)
    {
        var body = await ReadAsync(response, status);
        Assert.Equal(code, body.GetProperty("error").GetString());
        if (mention is not null)
            Assert.Contains(mention, body.GetProperty("message").GetString());
    }

    private static async Task<int> HeldCountAsync(DatabaseHttpHarness h) => (await h.Store.HeldNoteIdsAsync()).Count;

    [Fact]
    public async Task Trashing_rows_makes_one_batch_and_one_undo_restores_them_all()
    {
        await using var h = await SeedAsync();

        var body = await ReadAsync(await PostAsync(h, "db-1", Ids(["r0", "r2"])));

        var action = body.GetProperty("action");
        var entries = action.GetProperty("entries");
        Assert.Equal(2, entries.GetArrayLength());
        Assert.Equal(["r0", "r2"], entries.EnumerateArray().Select(e => e.GetProperty("itemId").GetString()));
        Assert.Single(entries.EnumerateArray().Select(e => e.GetProperty("batchId").GetString()).Distinct());
        Assert.Equal(action.GetProperty("batchId").GetString(), entries[0].GetProperty("batchId").GetString());
        Assert.Equal(0, body.GetProperty("skipped").GetArrayLength());

        var rows = await h.Databases.ListRowsAsync("db-1");
        Assert.Equal(["r1"], rows.Select(r => r.NoteId));

        var restored = await h.Trash.RestoreBatchAsync(action.GetProperty("batchId").GetString()!);

        Assert.Equal(2, restored.Count);
        Assert.All(restored, r => Assert.Equal(TrashRestoreOutcome.Restored, r.Outcome));
        Assert.Equal(["r0", "r1", "r2"], (await h.Databases.ListRowsAsync("db-1")).Select(r => r.NoteId));
        Assert.Equal(0, await HeldCountAsync(h));
    }

    [Fact]
    public async Task An_unknown_database_is_a_404()
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(await PostAsync(h, "ghost", Ids(["r0"])), HttpStatusCode.NotFound, "unknown_database");

        Assert.Equal(0, await HeldCountAsync(h));
    }

    [Fact]
    public async Task An_id_that_is_not_a_row_of_the_database_is_a_404_and_nothing_is_trashed()
    {
        await using var h = await SeedAsync();
        await AddDatabaseAsync(h, "db-2", "host-2", 1, "x");
        await h.Notes.SaveNoteAsync(new Note { NoteId = "plain", Title = "Plain" });

        await AssertErrorAsync(await PostAsync(h, "db-1", Ids(["r0", "x0"])), HttpStatusCode.NotFound, "unknown_row", "x0");
        await AssertErrorAsync(await PostAsync(h, "db-1", Ids(["r0", "plain"])), HttpStatusCode.NotFound, "unknown_row", "plain");
        await AssertErrorAsync(await PostAsync(h, "db-1", Ids(["r0", "host"])), HttpStatusCode.NotFound, "unknown_row", "host");
        await AssertErrorAsync(await PostAsync(h, "db-1", Ids(["r0", "ghost"])), HttpStatusCode.NotFound, "unknown_row", "ghost");

        Assert.Equal(0, await HeldCountAsync(h));
        Assert.Equal(3, (await h.Databases.ListRowsAsync("db-1")).Count);
    }

    [Fact]
    public async Task Duplicate_ids_are_trashed_once()
    {
        await using var h = await SeedAsync();

        var body = await ReadAsync(await PostAsync(h, "db-1", Ids(["r1", "r0", "r1", "r0"])));

        Assert.Equal(["r1", "r0"], body.GetProperty("action").GetProperty("entries").EnumerateArray().Select(e => e.GetProperty("itemId").GetString()));
        Assert.Equal(2, await HeldCountAsync(h));
    }

    [Fact]
    public async Task A_malformed_request_is_a_400()
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(await PostAsync(h, "db-1", "{}"), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PostAsync(h, "db-1", """{"noteIds":null}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PostAsync(h, "db-1", """{"noteIds":[]}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PostAsync(h, "db-1", """{"noteIds":["r0",""]}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PostAsync(h, "db-1", """{"noteIds":["r0","  "]}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PostAsync(h, "db-1", """{"noteIds":["r0",null]}"""), HttpStatusCode.BadRequest, "invalid_request");

        Assert.Equal(0, await HeldCountAsync(h));
    }

    [Fact]
    public async Task More_than_the_cap_is_a_400_and_repeats_of_one_id_do_not_count_toward_it()
    {
        await using var h = await SeedAsync();

        var tooMany = Enumerable.Range(0, 1001).Select(i => $"n{i}");
        await AssertErrorAsync(await PostAsync(h, "db-1", Ids(tooMany)), HttpStatusCode.BadRequest, "invalid_request");
        Assert.Equal(0, await HeldCountAsync(h));

        var repeats = Enumerable.Repeat("r0", 2000);
        var body = await ReadAsync(await PostAsync(h, "db-1", Ids(repeats)));
        Assert.Equal(1, body.GetProperty("action").GetProperty("entries").GetArrayLength());
    }

    [Fact]
    public async Task A_row_trashed_on_its_own_and_a_row_held_through_its_folder_are_skipped_and_listed()
    {
        await using var h = await SeedAsync(rows: 4);
        await h.Trash.DeleteAsync([new TrashDeleteRequest(NoteTrashSource.TrashKind, "r1")]);
        await h.Store.CaptureNoteAsync("r2", "folder-entry");

        var body = await ReadAsync(await PostAsync(h, "db-1", Ids(["r0", "r1", "r2", "r3"])));

        Assert.Equal(["r0", "r3"], body.GetProperty("action").GetProperty("entries").EnumerateArray().Select(e => e.GetProperty("itemId").GetString()));
        Assert.Equal(["r1", "r2"], body.GetProperty("skipped").EnumerateArray().Select(s => s.GetString()));
        Assert.Equal(4, await HeldCountAsync(h));
    }

    [Fact]
    public async Task When_every_row_is_already_held_nothing_is_trashed_and_all_are_skipped()
    {
        await using var h = await SeedAsync();
        await h.Trash.DeleteAsync([new TrashDeleteRequest(NoteTrashSource.TrashKind, "r0")]);

        var body = await ReadAsync(await PostAsync(h, "db-1", Ids(["r0"])));

        Assert.Equal(0, body.GetProperty("action").GetProperty("entries").GetArrayLength());
        Assert.Equal(["r0"], body.GetProperty("skipped").EnumerateArray().Select(s => s.GetString()));
        Assert.Equal(1, await HeldCountAsync(h));
    }

    [Fact]
    public async Task One_thousand_rows_are_trashed_in_one_batch_and_one_restore_brings_them_all_back()
    {
        await using var h = await SeedAsync(rows: 1000);
        var ids = Enumerable.Range(0, 1000).Select(i => $"r{i}").ToList();

        var clock = Stopwatch.StartNew();
        var response = await PostAsync(h, "db-1", Ids(ids));
        clock.Stop();
        var body = await ReadAsync(response);

        output.WriteLine($"Trashing 1000 database rows through the route took {clock.Elapsed.TotalSeconds:F2} s.");
        var entries = body.GetProperty("action").GetProperty("entries");
        Assert.Equal(1000, entries.GetArrayLength());
        var batchId = body.GetProperty("action").GetProperty("batchId").GetString()!;
        Assert.Equal(1000, entries.EnumerateArray().Count(e => e.GetProperty("batchId").GetString() == batchId));
        Assert.Equal(0, body.GetProperty("skipped").GetArrayLength());

        var held = await h.Store.HeldNoteIdsAsync();
        Assert.Equal(1000, ids.Count(held.ContainsKey));
        Assert.Empty(await h.Databases.ListRowsAsync("db-1"));

        clock.Restart();
        var restored = await h.Trash.RestoreBatchAsync(batchId);
        clock.Stop();

        output.WriteLine($"Restoring that batch took {clock.Elapsed.TotalSeconds:F2} s.");
        Assert.Equal(1000, restored.Count);
        Assert.All(restored, r => Assert.Equal(TrashRestoreOutcome.Restored, r.Outcome));
        Assert.Equal(0, await HeldCountAsync(h));
        Assert.Equal(1000, (await h.Databases.ListRowsAsync("db-1")).Count);
    }
}
