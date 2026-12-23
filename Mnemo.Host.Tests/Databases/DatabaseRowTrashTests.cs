using System.Diagnostics;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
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
    public async Task An_id_that_is_not_a_row_of_the_database_is_skipped_and_the_rest_are_trashed()
    {
        await using var h = await SeedAsync();
        await AddDatabaseAsync(h, "db-2", "host-2", 1, "x");
        await h.Notes.SaveNoteAsync(new Note { NoteId = "plain", Title = "Plain" });

        var body = await ReadAsync(await PostAsync(h, "db-1", Ids(["r0", "x0", "plain", "host", "ghost"])));

        Assert.Equal(["x0", "plain", "host", "ghost"], body.GetProperty("skipped").EnumerateArray().Select(s => s.GetString()));
        Assert.Equal(["r0"], body.GetProperty("action").GetProperty("entries").EnumerateArray().Select(e => e.GetProperty("itemId").GetString()));
        Assert.Equal(1, await HeldCountAsync(h));
        Assert.Equal(["r1", "r2"], (await h.Databases.ListRowsAsync("db-1")).Select(r => r.NoteId));
    }

    [Fact]
    public async Task A_row_whose_cells_or_title_changed_is_left_live_and_listed_as_changed()
    {
        await using var h = await SeedAsync(4);
        var cells = (await h.Databases.ListRowsAsync("db-1")).ToDictionary(r => r.NoteId, r => CellValueCodec.EncodeValues(r.Values));
        await h.Databases.UpdateRowAsync("r2", row => row with { Values = new Dictionary<string, CellValue> { ["note"] = new TextCell("text", "later") } });
        await h.Notes.SaveNoteAsync(new Note { NoteId = "r3", Title = "Typed" });
        string Expect(string id, string title) => $$"""{"values":{{cells[id]}},"title":{{JsonSerializer.Serialize(title)}}}""";

        var expect = "{\"r0\":" + Expect("r0", string.Empty) + ",\"r2\":" + Expect("r2", string.Empty) + ",\"r3\":" + Expect("r3", string.Empty) + "}";
        var body = await ReadAsync(await PostAsync(h, "db-1", "{\"noteIds\":[\"r0\",\"r1\",\"r2\",\"r3\"],\"expect\":" + expect + "}"));

        Assert.Equal(["r2", "r3"], body.GetProperty("changed").EnumerateArray().Select(c => c.GetString()));
        Assert.Equal(["r0", "r1"], body.GetProperty("action").GetProperty("entries").EnumerateArray().Select(e => e.GetProperty("itemId").GetString()));
        Assert.Equal(["r2", "r3"], (await h.Databases.ListRowsAsync("db-1")).Select(r => r.NoteId));
    }

    [Fact]
    public async Task A_row_whose_page_was_written_in_is_left_live_and_listed_as_changed()
    {
        await using var h = await SeedAsync(2);
        var ver = (await h.Notes.GetNoteAsync("r1"))!.Ver;
        await h.Store.CommitAsync("r1", [new Block { Type = BlockType.Text, Spans = [InlineSpan.Plain("typed")] }], ver, "c1");

        const string made = """{"values":{},"title":""}""";
        var body = await ReadAsync(await PostAsync(h, "db-1", $$$"""{"noteIds":["r0","r1"],"expect":{"r0":{{{made}}},"r1":{{{made}}} } }"""));

        Assert.Equal(["r1"], body.GetProperty("changed").EnumerateArray().Select(c => c.GetString()));
        Assert.Equal(["r1"], (await h.Databases.ListRowsAsync("db-1")).Select(r => r.NoteId));
    }

    [Theory]
    [InlineData("""{"title":""}""")]
    [InlineData("""{"values":{}}""")]
    [InlineData("null")]
    public async Task An_expected_row_without_its_values_and_title_is_refused(string wanted)
    {
        await using var h = await SeedAsync(1);

        await AssertErrorAsync(await PostAsync(h, "db-1", $$$"""{"noteIds":["r0"],"expect":{"r0":{{{wanted}}} } }"""), HttpStatusCode.BadRequest, "invalid_request");

        Assert.Single(await h.Databases.ListRowsAsync("db-1"));
    }

    [Fact]
    public async Task A_row_that_was_edited_and_put_back_still_matches_what_it_was_made_with()
    {
        await using var h = await SeedAsync(1);
        var made = Assert.Single(await h.Databases.ListRowsAsync("db-1"));
        await h.Databases.UpdateRowAsync("r0", row => row with { Values = new Dictionary<string, CellValue> { ["note"] = new TextCell("text", "later") } });
        await h.Databases.UpdateRowAsync("r0", row => row with { Values = made.Values });

        var expect = "{\"r0\":{\"values\":" + CellValueCodec.EncodeValues(made.Values) + ",\"title\":\"\"}}";
        var body = await ReadAsync(await PostAsync(h, "db-1", "{\"noteIds\":[\"r0\"],\"expect\":" + expect + "}"));

        Assert.Empty(body.GetProperty("changed").EnumerateArray());
        Assert.Empty(await h.Databases.ListRowsAsync("db-1"));
    }

    [Fact]
    public async Task A_failure_on_the_third_of_five_rows_answers_with_the_two_taken_and_the_failed_count()
    {
        var calls = 0;
        await using var h = new DatabaseHttpHarness(realTrash: true, wrapTrashSource: inner => new FailingSource(inner, () => ++calls == 3));
        await h.StartAsync();
        await AddDatabaseAsync(h, "db-1", "host", 5, "r");

        var body = await ReadAsync(await PostAsync(h, "db-1", Ids(["r0", "r1", "r2", "r3", "r4"])));

        var action = body.GetProperty("action");
        Assert.Equal(["r0", "r1"], action.GetProperty("entries").EnumerateArray().Select(e => e.GetProperty("itemId").GetString()));
        Assert.Equal(3, action.GetProperty("failedCount").GetInt32());
        Assert.False(string.IsNullOrEmpty(action.GetProperty("batchId").GetString()));
        Assert.Equal(["r2", "r3", "r4"], (await h.Databases.ListRowsAsync("db-1")).Select(r => r.NoteId));
        Assert.Equal(2, await HeldCountAsync(h));
    }

    [Fact]
    public async Task A_failure_on_the_first_row_is_still_an_error()
    {
        await using var h = new DatabaseHttpHarness(realTrash: true, wrapTrashSource: inner => new FailingSource(inner, () => true));
        await h.StartAsync();
        await AddDatabaseAsync(h, "db-1", "host", 2, "r");

        await Assert.ThrowsAsync<InvalidOperationException>(() => PostAsync(h, "db-1", Ids(["r0", "r1"])));

        Assert.Equal(0, await HeldCountAsync(h));
    }

    /// <summary>The note trash source with a prepare step that fails when told to.</summary>
    private sealed class FailingSource(ITrashSource inner, Func<bool> fail) : ITrashSource
    {
        public string Kind => inner.Kind;

        public Task<TrashSnapshot?> PrepareAsync(string itemId, CancellationToken cancellationToken = default) =>
            fail() ? throw new InvalidOperationException("forced") : inner.PrepareAsync(itemId, cancellationToken);

        public Task<TrashSnapshot?> CaptureAsync(string itemId, string entryId, CancellationToken cancellationToken = default) => inner.CaptureAsync(itemId, entryId, cancellationToken);

        public Task<TrashRestore> RestoreAsync(string entryId, TrashRestoreTarget? target = null, CancellationToken cancellationToken = default) => inner.RestoreAsync(entryId, target, cancellationToken);

        public Task<TrashPurge> PurgeAsync(string entryId, CancellationToken cancellationToken = default) => inner.PurgeAsync(entryId, cancellationToken);

        public Task<bool> HoldsAsync(string entryId, CancellationToken cancellationToken = default) => inner.HoldsAsync(entryId, cancellationToken);

        public Task<IReadOnlyCollection<string>> HeldEntryIdsAsync(CancellationToken cancellationToken = default) => inner.HeldEntryIdsAsync(cancellationToken);

        public Task ReleaseAsync(IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken = default) => inner.ReleaseAsync(entryIds, cancellationToken);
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
    public async Task A_page_under_a_trashed_row_names_the_entry_of_that_row()
    {
        await using var h = await SeedAsync();
        await h.Store.PutAsync(new Note { NoteId = "under", Title = "Under", ParentNoteId = "r0" });
        var body = await ReadAsync(await PostAsync(h, "db-1", Ids(["r0"])));
        var entry = Assert.Single(body.GetProperty("action").GetProperty("entries").EnumerateArray());

        var found = await ReadAsync(await h.Client.GetAsync("/api/notes/under/trash-entry"));
        var live = await ReadAsync(await h.Client.GetAsync("/api/notes/r1/trash-entry"));

        Assert.Equal(1, entry.GetProperty("containedCount").GetInt32());
        Assert.Equal(entry.GetProperty("id").GetString(), found.GetProperty("entryId").GetString());
        Assert.Equal(JsonValueKind.Null, live.GetProperty("entryId").ValueKind);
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
