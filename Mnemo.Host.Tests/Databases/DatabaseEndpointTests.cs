using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Routing;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Model;
using Xunit;

namespace Mnemo.Host.Tests.Databases;

/// <summary>
/// The database routes over a real store: every route's success and 404, each refusal the cells,
/// position and title routes list, a write to a held row, and the note title route the row titles use.
/// </summary>
public sealed class DatabaseEndpointTests
{
    private const string Properties =
        """
        [
          {"id":"title","name":"Name","type":"title","config":{}},
          {"id":"txt11111","name":"Notes","type":"text","config":{}},
          {"id":"num11111","name":"Count","type":"number","config":{}},
          {"id":"chk11111","name":"Done","type":"check","config":{}},
          {"id":"old11111","name":"Old","type":"text","config":{},"deleted":true},
          {"id":"fut11111","name":"Future","type":"hologram","config":{}},
          {"id":"cre11111","name":"Created","type":"created","config":{}},
          {"id":"raw11111","name":5}
        ]
        """;

    private const string Views = """[{"id":"p8w2n5qr","name":"Table","layout":"table","order":"i","filters":[],"sorts":[],"group":null,"visible":["title"],"widths":{},"openIn":"peek","ownerBlockId":null}]""";

    private static Block DatabaseBlock(string id) => new()
    {
        Type = BlockType.Database,
        Payload = new DatabasePayload(id),
        Spans = [InlineSpan.Plain(string.Empty)],
    };

    /// <summary>A started harness holding database <c>db-1</c> on host note <c>host</c> with rows r0, r1 and r2 in that order.</summary>
    private static async Task<DatabaseHttpHarness> SeedAsync(string placement = DatabaseNames.PlacementPage, bool block = true)
    {
        var h = new DatabaseHttpHarness();
        await h.StartAsync();
        var host = new Note { NoteId = "host", Title = "Tasks page" };
        if (block)
            host.Blocks = [DatabaseBlock("db-1")];

        var record = new DatabaseRecord(
            "db-1",
            "host",
            placement,
            "Inline name",
            DatabaseSchemaCodec.DecodeProperties(Properties),
            DatabaseSchemaCodec.DecodeViews(Views),
            default,
            default);
        List<NewRow> rows = [.. Enumerable.Range(0, 3).Select(i => new NewRow(new Note { NoteId = $"r{i}", Title = string.Empty }))];
        var created = await h.Databases.CreateAsync(record, host, rows);
        Assert.True(created.IsSuccess, created.ErrorMessage);
        return h;
    }

    private static StringContent Body(string json) => new(json, Encoding.UTF8, "application/json");

    private static async Task<JsonElement> ReadAsync(HttpResponseMessage response)
    {
        using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return document.RootElement.Clone();
    }

    private static async Task<string[]> OrderAsync(DatabaseHttpHarness h)
    {
        var rows = await ReadAsync(await h.Client.GetAsync("/api/databases/db-1/rows"));
        return [.. rows.EnumerateArray().Select(r => r.GetProperty("noteId").GetString()!)];
    }

    private static async Task AssertErrorAsync(HttpResponseMessage response, HttpStatusCode status, string code)
    {
        Assert.Equal(status, response.StatusCode);
        Assert.Equal(code, (await ReadAsync(response)).GetProperty("error").GetString());
    }

    private static async Task SetValuesAsync(DatabaseHttpHarness h, string noteId, string valuesJson)
    {
        await using var connection = new SqliteConnection($"Data Source={h.DatabasePath}");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "UPDATE DatabaseRows SET ValuesJson = $values WHERE NoteId = $note";
        cmd.Parameters.AddWithValue("$values", valuesJson);
        cmd.Parameters.AddWithValue("$note", noteId);
        await cmd.ExecuteNonQueryAsync();
    }

    // ---- Reading -----------------------------------------------------------------------------------

    [Fact]
    public async Task A_page_database_reads_with_its_host_title_and_stored_json()
    {
        await using var h = await SeedAsync();

        var response = await h.Client.GetAsync("/api/databases/db-1");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await ReadAsync(response);
        Assert.Equal("Tasks page", body.GetProperty("title").GetString());
        Assert.Equal("page", body.GetProperty("placement").GetString());
        Assert.Equal("host", body.GetProperty("hostNoteId").GetString());
        Assert.True(body.GetProperty("isLive").GetBoolean());
        Assert.Equal(JsonValueKind.Array, body.GetProperty("properties").ValueKind);
        Assert.Equal("title", body.GetProperty("properties")[0].GetProperty("id").GetString());
        Assert.Equal(5, body.GetProperty("properties")[7].GetProperty("name").GetInt32());
        Assert.Equal("table", body.GetProperty("views")[0].GetProperty("layout").GetString());
    }

    [Fact]
    public async Task An_inline_database_reads_with_its_own_title_and_is_not_live_without_its_block()
    {
        await using var h = await SeedAsync(DatabaseNames.PlacementInline, block: false);

        var body = await ReadAsync(await h.Client.GetAsync("/api/databases/db-1"));

        Assert.Equal("Inline name", body.GetProperty("title").GetString());
        Assert.False(body.GetProperty("isLive").GetBoolean());
    }

    [Fact]
    public async Task Reading_a_missing_database_is_a_404()
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(await h.Client.GetAsync("/api/databases/nope"), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await h.Client.GetAsync("/api/databases/nope/rows"), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await h.Client.GetAsync("/api/databases/nope/rows/r0"), HttpStatusCode.NotFound, "unknown_database");
    }

    [Fact]
    public async Task Rows_list_in_order_with_their_fields_and_leave_out_a_held_row()
    {
        await using var h = await SeedAsync();
        await SetValuesAsync(h, "r1", """{"txt11111":{"t":"text","v":"hello"},"num11111":{"t":"number","v":2.5}}""");

        var rows = await ReadAsync(await h.Client.GetAsync("/api/databases/db-1/rows"));

        Assert.Equal(["r0", "r1", "r2"], rows.EnumerateArray().Select(r => r.GetProperty("noteId").GetString()));
        var second = rows[1];
        Assert.Equal(JsonValueKind.String, second.GetProperty("title").ValueKind);
        Assert.Equal(JsonValueKind.String, second.GetProperty("sortKey").ValueKind);
        Assert.Equal("hello", second.GetProperty("values").GetProperty("txt11111").GetProperty("v").GetString());
        Assert.Equal(2.5, second.GetProperty("values").GetProperty("num11111").GetProperty("v").GetDouble());
        Assert.False(second.GetProperty("held").GetBoolean());
        foreach (var key in new[] { "emoji", "createdAt", "modifiedAt" })
            Assert.True(second.TryGetProperty(key, out _), key);
        Assert.Equal((await h.Databases.GetRowAsync("r1"))!.UpdatedAt, second.GetProperty("updatedAt").GetDateTimeOffset());

        await h.Store.CaptureNoteAsync("r1", "entry-1");
        Assert.Equal(["r0", "r2"], await OrderAsync(h));
    }

    [Fact]
    public async Task One_row_reads_and_a_row_of_another_database_is_a_404()
    {
        await using var h = await SeedAsync();

        var row = await ReadAsync(await h.Client.GetAsync("/api/databases/db-1/rows/r1"));
        Assert.Equal("r1", row.GetProperty("noteId").GetString());

        await AssertErrorAsync(await h.Client.GetAsync("/api/databases/db-1/rows/ghost"), HttpStatusCode.NotFound, "unknown_row");
        await h.Notes.SaveNoteAsync(new Note { NoteId = "other-host", Title = "Other" });
        Assert.True((await h.Databases.CreateAsync(
            new DatabaseRecord("db-2", "other-host", "inline", "Two", DatabaseSchemaCodec.DecodeProperties(Properties), DatabaseSchemaCodec.DecodeViews(Views), default, default),
            null,
            [new NewRow(new Note { NoteId = "x0" })])).IsSuccess);
        await AssertErrorAsync(await h.Client.GetAsync("/api/databases/db-1/rows/x0"), HttpStatusCode.NotFound, "unknown_row");
    }

    [Fact]
    public async Task Rows_with_a_limit_return_the_first_rows_in_order_and_the_total_in_a_header()
    {
        await using var h = await SeedAsync();
        await h.Store.CaptureNoteAsync("r1", "entry-1");

        var limited = await h.Client.GetAsync("/api/databases/db-1/rows?limit=1");
        var all = await h.Client.GetAsync("/api/databases/db-1/rows?limit=1000");

        Assert.Equal(["r0"], (await ReadAsync(limited)).EnumerateArray().Select(r => r.GetProperty("noteId").GetString()));
        Assert.Equal("2", limited.Headers.GetValues("X-Total-Count").Single());
        Assert.Equal(["r0", "r2"], (await ReadAsync(all)).EnumerateArray().Select(r => r.GetProperty("noteId").GetString()));
        Assert.Equal("2", all.Headers.GetValues("X-Total-Count").Single());
    }

    [Fact]
    public async Task Rows_without_a_limit_return_every_row_and_the_total()
    {
        await using var h = await SeedAsync();

        var response = await h.Client.GetAsync("/api/databases/db-1/rows");

        Assert.Equal(3, (await ReadAsync(response)).GetArrayLength());
        Assert.Equal("3", response.Headers.GetValues("X-Total-Count").Single());
    }

    [Theory]
    [InlineData("0")]
    [InlineData("-1")]
    [InlineData("abc")]
    [InlineData("1001")]
    [InlineData("")]
    public async Task A_row_limit_that_is_not_a_whole_number_from_1_to_1000_is_refused(string limit)
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(await h.Client.GetAsync($"/api/databases/db-1/rows?limit={limit}"), HttpStatusCode.BadRequest, "invalid_limit");
    }

    [Fact]
    public async Task A_held_row_reads_with_held_true()
    {
        await using var h = await SeedAsync();
        await h.Store.CaptureNoteAsync("r1", "entry-1");

        var row = await ReadAsync(await h.Client.GetAsync("/api/databases/db-1/rows/r1"));

        Assert.True(row.GetProperty("held").GetBoolean());
    }

    // ---- Creating rows -----------------------------------------------------------------------------

    [Fact]
    public async Task A_new_row_has_an_empty_title_and_goes_to_the_end()
    {
        await using var h = await SeedAsync();

        var response = await h.Client.PostAsync("/api/databases/db-1/rows", Body("{}"));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var row = await ReadAsync(response);
        var id = row.GetProperty("noteId").GetString()!;
        Assert.Equal(string.Empty, row.GetProperty("title").GetString());
        Assert.False(row.GetProperty("held").GetBoolean());
        Assert.Equal(["r0", "r1", "r2", id], await OrderAsync(h));
        var stored = await h.Notes.GetNoteAsync(id);
        Assert.Equal("host", stored!.ParentNoteId);
        Assert.Equal(string.Empty, stored.Title);
    }

    [Fact]
    public async Task A_new_row_goes_after_before_or_between_its_neighbours()
    {
        await using var h = await SeedAsync();

        var after = await ReadAsync(await h.Client.PostAsync("/api/databases/db-1/rows", Body("""{"afterRowId":"r0"}""")));
        var before = await ReadAsync(await h.Client.PostAsync("/api/databases/db-1/rows", Body("""{"beforeRowId":"r0"}""")));
        var between = await ReadAsync(await h.Client.PostAsync("/api/databases/db-1/rows", Body("""{"afterRowId":"r1","beforeRowId":"r2"}""")));

        Assert.Equal(
            [before.GetProperty("noteId").GetString()!, "r0", after.GetProperty("noteId").GetString()!, "r1", between.GetProperty("noteId").GetString()!, "r2"],
            await OrderAsync(h));
    }

    [Fact]
    public async Task A_new_row_with_cells_stores_them_and_drops_an_empty_one()
    {
        await using var h = await SeedAsync();

        var response = await h.Client.PostAsync("/api/databases/db-1/rows", Body(
            """{"cells":{"txt11111":{"t":"text","v":"hi"},"num11111":{"t":"number","v":3},"chk11111":{"t":"check","v":false}}}"""));

        var values = (await ReadAsync(response)).GetProperty("values");
        Assert.Equal("hi", values.GetProperty("txt11111").GetProperty("v").GetString());
        Assert.Equal(3, values.GetProperty("num11111").GetProperty("v").GetInt32());
        Assert.False(values.TryGetProperty("chk11111", out _));
    }

    [Fact]
    public async Task Creating_a_row_refuses_what_the_position_and_cells_rules_refuse()
    {
        await using var h = await SeedAsync();
        var post = (string json) => h.Client.PostAsync("/api/databases/db-1/rows", Body(json));

        await AssertErrorAsync(await h.Client.PostAsync("/api/databases/nope/rows", Body("{}")), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await post("""{"afterRowId":"ghost"}"""), HttpStatusCode.BadRequest, "database_neighbour_missing");
        await AssertErrorAsync(await post("""{"beforeRowId":"ghost"}"""), HttpStatusCode.BadRequest, "database_neighbour_missing");
        await AssertErrorAsync(await post("""{"afterRowId":"r2","beforeRowId":"r1"}"""), HttpStatusCode.BadRequest, "database_position_invalid");
        await AssertErrorAsync(await post("""{"afterRowId":"r1","beforeRowId":"r1"}"""), HttpStatusCode.BadRequest, "database_position_invalid");
        await AssertErrorAsync(await post("""{"cells":{"nope0000":{"t":"text","v":"x"}}}"""), HttpStatusCode.BadRequest, "unknown_property");
        await AssertErrorAsync(await post("""{"cells":{"txt11111":{"t":"ref","v":["a"]}}}"""), HttpStatusCode.BadRequest, "database_cell_readonly");
        Assert.Equal(["r0", "r1", "r2"], await OrderAsync(h));
    }

    [Fact]
    public async Task Creating_a_row_in_a_database_whose_host_is_held_is_a_conflict()
    {
        await using var h = await SeedAsync();
        await h.Store.CaptureNoteAsync("host", "entry-1");

        await AssertErrorAsync(await h.Client.PostAsync("/api/databases/db-1/rows", Body("{}")), HttpStatusCode.Conflict, "database_host_unavailable");
    }

    // ---- Cells -------------------------------------------------------------------------------------

    [Fact]
    public async Task Setting_and_clearing_cells_changes_only_those_cells_and_stamps_the_edit()
    {
        await using var h = await SeedAsync();
        var before = (await h.Databases.GetRowAsync("r0"))!;
        await Task.Delay(50);
        await SetValuesAsync(h, "r0", """{"txt11111":{"t":"text","v":"keep"},"num11111":{"t":"number","v":1}}""");

        var response = await h.Client.PutAsync("/api/databases/db-1/rows/r0/cells", Body(
            """{"set":{"chk11111":{"t":"check","v":true}},"clear":["num11111"]}"""));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await ReadAsync(response);
        var values = body.GetProperty("values");
        Assert.Equal("keep", values.GetProperty("txt11111").GetProperty("v").GetString());
        Assert.True(values.GetProperty("chk11111").GetProperty("v").GetBoolean());
        Assert.False(values.TryGetProperty("num11111", out _));
        var after = (await h.Databases.GetRowAsync("r0"))!;
        Assert.True(after.UpdatedAt > before.UpdatedAt);
        Assert.Equal(after.UpdatedAt, body.GetProperty("updatedAt").GetDateTimeOffset());
    }

    [Fact]
    public async Task A_set_cell_keeps_no_extra_keys_from_the_request()
    {
        await using var h = await SeedAsync();

        await h.Client.PutAsync("/api/databases/db-1/rows/r0/cells", Body("""{"set":{"txt11111":{"t":"text","v":"x","future":1}}}"""));

        var stored = (await h.Databases.GetRowAsync("r0"))!;
        Assert.Null(stored.Values["txt11111"].Extra);
    }

    [Theory]
    [InlineData("""{"set":{"nope0000":{"t":"text","v":"x"}}}""", "unknown_property")]
    [InlineData("""{"set":{"old11111":{"t":"text","v":"x"}}}""", "unknown_property")]
    [InlineData("""{"clear":["nope0000"]}""", "unknown_property")]
    [InlineData("""{"clear":["old11111"]}""", "unknown_property")]
    [InlineData("""{"set":{"title":{"t":"text","v":"x"}}}""", "database_cell_readonly")]
    [InlineData("""{"set":{"cre11111":{"t":"text","v":"x"}}}""", "database_cell_readonly")]
    [InlineData("""{"set":{"fut11111":{"t":"text","v":"x"}}}""", "database_cell_readonly")]
    [InlineData("""{"set":{"raw11111":{"t":"text","v":"x"}}}""", "database_cell_readonly")]
    [InlineData("""{"clear":["title"]}""", "database_cell_readonly")]
    [InlineData("""{"set":{"txt11111":{"t":"ref","v":["a"]}}}""", "database_cell_readonly")]
    [InlineData("""{"set":{"txt11111":{"t":"mystery","v":"x"}}}""", "database_cell_readonly")]
    [InlineData("""{"set":{"txt11111":{"t":"text","v":5}}}""", "database_cell_readonly")]
    [InlineData("""{"set":{"txt11111":{"t":"number","v":5}}}""", "database_cell_type")]
    [InlineData("""{"set":{"num11111":{"t":"text","v":"5"}}}""", "database_cell_type")]
    public async Task A_cell_write_that_breaks_a_rule_is_a_400_and_writes_nothing(string body, string code)
    {
        await using var h = await SeedAsync();
        var before = await h.Databases.GetRowAsync("r0");

        await AssertErrorAsync(await h.Client.PutAsync("/api/databases/db-1/rows/r0/cells", Body(body)), HttpStatusCode.BadRequest, code);

        var after = (await h.Databases.GetRowAsync("r0"))!;
        Assert.Equal(CellValueCodec.EncodeValues(before!.Values), CellValueCodec.EncodeValues(after.Values));
        Assert.Equal((before.SortKey, before.UpdatedAt), (after.SortKey, after.UpdatedAt));
    }

    [Fact]
    public async Task A_cell_the_build_cannot_write_stays_as_stored_and_a_write_aimed_at_it_is_refused()
    {
        await using var h = await SeedAsync();
        await SetValuesAsync(h, "r0", """{"txt11111":{"t":"ref","v":["a"]},"num11111":{"t":"mystery","v":1}}""");

        await AssertErrorAsync(await h.Client.PutAsync("/api/databases/db-1/rows/r0/cells", Body("""{"set":{"txt11111":{"t":"text","v":"x"}}}""")), HttpStatusCode.BadRequest, "database_cell_readonly");
        await AssertErrorAsync(await h.Client.PutAsync("/api/databases/db-1/rows/r0/cells", Body("""{"clear":["num11111"]}""")), HttpStatusCode.BadRequest, "database_cell_readonly");

        var ok = await h.Client.PutAsync("/api/databases/db-1/rows/r0/cells", Body("""{"set":{"chk11111":{"t":"check","v":true}}}"""));
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        var values = (await ReadAsync(ok)).GetProperty("values");
        Assert.Equal("ref", values.GetProperty("txt11111").GetProperty("t").GetString());
        Assert.Equal("mystery", values.GetProperty("num11111").GetProperty("t").GetString());
    }

    [Fact]
    public async Task A_cell_write_to_a_missing_database_or_a_row_not_in_it_is_a_404()
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(await h.Client.PutAsync("/api/databases/nope/rows/r0/cells", Body("{}")), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await h.Client.PutAsync("/api/databases/db-1/rows/ghost/cells", Body("{}")), HttpStatusCode.NotFound, "unknown_row");
    }

    [Fact]
    public async Task A_cell_write_to_a_held_row_is_stored_and_says_held()
    {
        await using var h = await SeedAsync();
        await h.Store.CaptureNoteAsync("r1", "entry-1");

        var response = await h.Client.PutAsync("/api/databases/db-1/rows/r1/cells", Body("""{"set":{"txt11111":{"t":"text","v":"kept"}}}"""));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var row = await ReadAsync(response);
        Assert.True(row.GetProperty("held").GetBoolean());
        Assert.Equal("kept", row.GetProperty("values").GetProperty("txt11111").GetProperty("v").GetString());
        Assert.Equal("kept", ((TextCell)(await h.Databases.GetRowAsync("r1"))!.Values["txt11111"]).Value);
    }

    // ---- Position ----------------------------------------------------------------------------------

    [Fact]
    public async Task A_row_moves_after_before_and_between_without_stamping_an_edit()
    {
        await using var h = await SeedAsync();
        var stamp = (await h.Databases.GetRowAsync("r0"))!.UpdatedAt;
        var put = (string row, string place) => h.Client.PutAsync($"/api/databases/db-1/rows/{row}/position", Body($$"""{"viewId":"p8w2n5qr"{{place}}}"""));

        Assert.Equal(HttpStatusCode.OK, (await put("r0", ""","afterRowId":"r2" """)).StatusCode);
        Assert.Equal(["r1", "r2", "r0"], await OrderAsync(h));

        Assert.Equal(HttpStatusCode.OK, (await put("r0", ""","beforeRowId":"r1" """)).StatusCode);
        Assert.Equal(["r0", "r1", "r2"], await OrderAsync(h));

        Assert.Equal(HttpStatusCode.OK, (await put("r2", ""","afterRowId":"r0","beforeRowId":"r1" """)).StatusCode);
        Assert.Equal(["r0", "r2", "r1"], await OrderAsync(h));

        Assert.Equal(HttpStatusCode.OK, (await put("r0", "")).StatusCode);
        Assert.Equal(["r2", "r1", "r0"], await OrderAsync(h));

        Assert.Equal(stamp, (await h.Databases.GetRowAsync("r0"))!.UpdatedAt);
    }

    [Fact]
    public async Task A_move_returns_the_row_with_its_new_key_in_the_view_and_leaves_its_sort_key()
    {
        await using var h = await SeedAsync();
        var sortKey = (await h.Databases.GetRowAsync("r0"))!.SortKey;

        var placed = await ReadAsync(await h.Client.PutAsync("/api/databases/db-1/rows/r0/position", Body("""{"afterRowId":"r2","viewId":"p8w2n5qr"}""")));

        var row = placed.GetProperty("row");
        Assert.Equal("r0", row.GetProperty("noteId").GetString());
        Assert.Equal(sortKey, row.GetProperty("sortKey").GetString());
        Assert.Equal((await h.Databases.GetRowAsync("r0"))!.Orders["p8w2n5qr"], row.GetProperty("orders").GetProperty("p8w2n5qr").GetString());
        Assert.Equal(JsonValueKind.Null, placed.GetProperty("previousKey").ValueKind);
    }

    [Fact]
    public async Task A_move_refuses_missing_rows_views_neighbours_out_of_order_and_a_row_next_to_itself()
    {
        await using var h = await SeedAsync();
        var put = (string row, string json) => h.Client.PutAsync($"/api/databases/db-1/rows/{row}/position", Body(json));
        const string View = "\"viewId\":\"p8w2n5qr\"";

        await AssertErrorAsync(await h.Client.PutAsync("/api/databases/nope/rows/r0/position", Body($"{{{View}}}")), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await put("ghost", $"{{{View}}}"), HttpStatusCode.NotFound, "unknown_row");
        await AssertErrorAsync(await put("r0", "{}"), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await put("r0", """{"viewId":"nope"}"""), HttpStatusCode.NotFound, "unknown_view");
        await AssertErrorAsync(await put("r0", $$"""{"afterRowId":"ghost",{{View}}}"""), HttpStatusCode.BadRequest, "database_neighbour_missing");
        await AssertErrorAsync(await put("r0", $$"""{"afterRowId":"r2","beforeRowId":"r1",{{View}}}"""), HttpStatusCode.BadRequest, "database_position_invalid");
        await AssertErrorAsync(await put("r0", $$"""{"afterRowId":"r0",{{View}}}"""), HttpStatusCode.BadRequest, "database_position_invalid");
        await AssertErrorAsync(await put("r0", $$"""{"beforeRowId":"r0",{{View}}}"""), HttpStatusCode.BadRequest, "database_position_invalid");
        Assert.Equal(["r0", "r1", "r2"], await OrderAsync(h));
    }

    // ---- Database title ----------------------------------------------------------------------------

    [Fact]
    public async Task An_inline_database_renames_and_a_page_database_does_not()
    {
        await using var inline = await SeedAsync(DatabaseNames.PlacementInline);
        var renamed = await inline.Client.PutAsync("/api/databases/db-1/title", Body("""{"title":"  Reading list  "}"""));
        Assert.Equal(HttpStatusCode.OK, renamed.StatusCode);
        Assert.Equal("Reading list", (await ReadAsync(renamed)).GetProperty("title").GetString());
        Assert.Equal("Reading list", (await inline.Databases.GetAsync("db-1"))!.Title);

        await AssertErrorAsync(await inline.Client.PutAsync("/api/databases/db-1/title", Body("""{"title":"  "}""")), HttpStatusCode.BadRequest, "invalid_name");
        await AssertErrorAsync(await inline.Client.PutAsync("/api/databases/nope/title", Body("""{"title":"x"}""")), HttpStatusCode.NotFound, "unknown_database");

        await using var page = await SeedAsync();
        await AssertErrorAsync(await page.Client.PutAsync("/api/databases/db-1/title", Body("""{"title":"x"}""")), HttpStatusCode.BadRequest, "database_title_page");
        Assert.Equal("Inline name", (await page.Databases.GetAsync("db-1"))!.Title);
    }

    // ---- Note titles -------------------------------------------------------------------------------

    [Fact]
    public async Task Renaming_a_note_changes_the_title_and_modified_time_and_leaves_the_version()
    {
        await using var h = await SeedAsync();
        var before = (await h.Notes.GetNoteAsync("r0"))!;
        var changes = new List<NoteChange>();
        h.Store.Changed += (_, change) => changes.Add(change);

        await Task.Delay(50);
        var response = await h.Client.PutAsync("/api/notes/r0/title", Body("""{"title":"  First row  "}"""));

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var after = (await h.Notes.GetNoteAsync("r0"))!;
        Assert.Equal("First row", after.Title);
        Assert.Equal(before.Ver, after.Ver);
        Assert.True(after.ModifiedAt > before.ModifiedAt);
        Assert.Equal("First row", (await h.Databases.GetRowAsync("r0"))!.Title);
        Assert.Contains(changes, c => c.Kind == NoteChangeKind.Metadata && c.NoteId == "r0");
    }

    [Fact]
    public async Task A_note_title_route_leaves_every_other_field()
    {
        await using var h = await SeedAsync();
        await h.Client.PutAsync("/api/notes/r0/metadata", Body("""{"title":"","folderId":null,"parentNoteId":"host","order":3,"isFavorite":true,"emoji":"x","tags":["a"]}"""));

        await h.Client.PutAsync("/api/notes/r0/title", Body("""{"title":"Named"}"""));

        var note = (await h.Notes.GetNoteAsync("r0"))!;
        Assert.Equal("Named", note.Title);
        Assert.True(note.IsFavorite);
        Assert.Equal(3, note.Order);
        Assert.Equal("x", note.Emoji);
        Assert.Equal(["a"], note.Tags);
        Assert.Equal("host", note.ParentNoteId);
    }

    [Fact]
    public async Task An_empty_note_title_is_accepted_and_a_missing_one_is_not()
    {
        await using var h = await SeedAsync();
        await h.Notes.SaveNoteAsync(new Note { NoteId = "plain", Title = "Plain" });
        await h.Client.PutAsync("/api/notes/r0/title", Body("""{"title":"Named"}"""));

        Assert.Equal(HttpStatusCode.NoContent, (await h.Client.PutAsync("/api/notes/r0/title", Body("""{"title":"  "}"""))).StatusCode);
        Assert.Equal(string.Empty, (await h.Notes.GetNoteAsync("r0"))!.Title);
        Assert.Equal(string.Empty, (await h.Databases.GetRowAsync("r0"))!.Title);

        await AssertErrorAsync(await h.Client.PutAsync("/api/notes/plain/title", Body("{}")), HttpStatusCode.BadRequest, "invalid_name");
        Assert.Equal("Plain", (await h.Notes.GetNoteAsync("plain"))!.Title);
        Assert.Equal(HttpStatusCode.NoContent, (await h.Client.PutAsync("/api/notes/plain/title", Body("""{"title":""}"""))).StatusCode);
        Assert.Equal(string.Empty, (await h.Notes.GetNoteAsync("plain"))!.Title);
    }

    [Fact]
    public async Task An_untitled_page_database_host_keeps_an_empty_title_through_metadata_and_title()
    {
        await using var h = await SeedAsync();
        var created = await h.Client.PostAsync("/api/databases", Body("""{"placement":"page"}"""));
        using var document = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
        var hostId = document.RootElement.GetProperty("hostNoteId").GetString()!;

        Assert.Equal(HttpStatusCode.NoContent, (await h.Client.PutAsync($"/api/notes/{hostId}/metadata", Body("""{"title":"","folderId":null,"parentNoteId":"host","order":2,"isFavorite":false}"""))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await h.Client.PutAsync($"/api/notes/{hostId}/title", Body("""{"title":" "}"""))).StatusCode);
        var host = await h.Notes.GetNoteAsync(hostId);
        Assert.Equal(string.Empty, host!.Title);
        Assert.Equal("host", host.ParentNoteId);
    }

    [Fact]
    public async Task A_missing_title_never_clears_a_rows_name()
    {
        await using var h = await SeedAsync();
        await h.Client.PutAsync("/api/notes/r0/title", Body("""{"title":"Named"}"""));

        await AssertErrorAsync(await h.Client.PutAsync("/api/notes/r0/title", Body("{}")), HttpStatusCode.BadRequest, "invalid_name");
        await AssertErrorAsync(await h.Client.PutAsync("/api/notes/r0/title", Body("""{"title":null}""")), HttpStatusCode.BadRequest, "invalid_name");
        await AssertErrorAsync(
            await h.Client.PutAsync("/api/notes/r0/metadata", Body("""{"folderId":null,"parentNoteId":"host","order":0,"isFavorite":false}""")),
            HttpStatusCode.BadRequest,
            "invalid_name");

        Assert.Equal("Named", (await h.Notes.GetNoteAsync("r0"))!.Title);
    }

    [Fact]
    public async Task Renaming_a_missing_or_held_note_is_a_404()
    {
        await using var h = await SeedAsync();
        await h.Store.CaptureNoteAsync("r1", "entry-1");

        await AssertErrorAsync(await h.Client.PutAsync("/api/notes/ghost/title", Body("""{"title":"x"}""")), HttpStatusCode.NotFound, "unknown_note");
        await AssertErrorAsync(await h.Client.PutAsync("/api/notes/r1/title", Body("""{"title":"x"}""")), HttpStatusCode.NotFound, "unknown_note");
    }

    [Fact]
    public async Task The_metadata_route_accepts_an_empty_title_for_a_row_and_for_a_note()
    {
        await using var h = await SeedAsync();
        await h.Notes.SaveNoteAsync(new Note { NoteId = "plain", Title = "Plain" });
        const string wire = """{"title":"","folderId":null,"parentNoteId":null,"order":0,"isFavorite":true,"emoji":null,"cover":null,"coverCrop":null}""";

        var row = await h.Client.PutAsync("/api/notes/r0/metadata", Body(wire.Replace("\"parentNoteId\":null", "\"parentNoteId\":\"host\"")));
        Assert.Equal(HttpStatusCode.NoContent, row.StatusCode);
        Assert.True((await h.Notes.GetNoteAsync("r0"))!.IsFavorite);
        Assert.Equal(string.Empty, (await h.Notes.GetNoteAsync("r0"))!.Title);

        Assert.Equal(HttpStatusCode.NoContent, (await h.Client.PutAsync("/api/notes/plain/metadata", Body(wire))).StatusCode);
        Assert.Equal(string.Empty, (await h.Notes.GetNoteAsync("plain"))!.Title);
    }

    [Theory]
    [InlineData(false, "notes_migrating")]
    [InlineData(true, "library_migrating")]
    public async Task Every_route_but_the_import_cancel_is_closed_until_both_migrations_complete(bool notesMigrated, string error)
    {
        await using var h = new DatabaseHttpHarness(library: notesMigrated ? new WaitingLibrary() : null);
        await h.StartAsync(migrated: notesMigrated);
        const string cancel = "/api/databases/import/csv/{uploadId}";
        var routes = h.Routes.Where(r => r.RoutePattern.RawText!.StartsWith("/api/databases", StringComparison.Ordinal)).ToList();
        Assert.Contains(routes, r => r.RoutePattern.RawText == cancel);

        foreach (var route in routes)
        {
            var path = Regex.Replace(route.RoutePattern.RawText!, "{[^}]+}", "x");
            var method = new HttpMethod(route.Metadata.GetMetadata<IHttpMethodMetadata>()!.HttpMethods.Single());
            using var request = new HttpRequestMessage(method, path);
            if (method != HttpMethod.Get && method != HttpMethod.Delete)
                request.Content = Body("{}");

            var response = await h.Client.SendAsync(request);

            if (route.RoutePattern.RawText == cancel)
                Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
            else
                await AssertErrorAsync(response, HttpStatusCode.ServiceUnavailable, error);
        }
    }

    private sealed class WaitingLibrary : ILibraryMigrator
    {
        public bool IsReady => false;

        public string? FailureMessage => null;

        public string? SnapshotPath => null;

        public Task MigrateAsync(CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}
