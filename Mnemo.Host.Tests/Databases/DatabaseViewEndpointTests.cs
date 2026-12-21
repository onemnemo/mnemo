using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Mnemo.Core.Models;
using Mnemo.Host.Databases;
using Mnemo.Infrastructure.Services.Databases.Model;
using Xunit;

namespace Mnemo.Host.Tests.Databases;

/// <summary>
/// The view, filter and sort routes over a real store: each route's success, 404s and refusal codes, raw
/// targets refused with their raw siblings unchanged in storage, unknown keys surviving, widths and group
/// edits, the last view rule, duplicates under new ids, and the order of new views and of sorts.
/// </summary>
[Collection("Database id candidate source")]
public sealed class DatabaseViewEndpointTests
{
    private const string Properties =
        """
        [
          {"id":"title","name":"Name","type":"title","config":{}},
          {"id":"txt11111","name":"Notes","type":"text","config":{}},
          {"id":"num11111","name":"Count","type":"number","config":{}},
          {"id":"del11111","name":"Gone","type":"text","config":{},"deleted":true},
          {"id":"raw11111","name":5}
        ]
        """;

    private const string Views =
        """
        [
          {"id":"vw111111","name":"Table","layout":"table","order":"i",
           "filters":[
             {"id":"flt11111","propertyId":"txt11111","condition":"contains","value":{"text":"a"},"fx":1},
             {"id":"rawf1111","condition":5,"keep":"me"},
             {"id":"flt33333","propertyId":"title","condition":"is_empty"}],
           "sorts":[
             {"id":"srt11111","propertyId":"title","direction":"asc","sx":1},
             {"id":"raws1111","direction":5},
             {"id":"srt33333","propertyId":"txt11111","direction":"desc"}],
           "group":{"propertyId":"txt11111","hideEmpty":true,"gx":1},
           "visible":["title","txt11111"],"widths":{"title":200,"txt11111":120},"openIn":"peek","ownerBlockId":"blk-1","vx":{"keep":1}},
          {"id":"vw222222","name":"All","layout":"table","order":"j","filters":[],"sorts":[],"group":null,"widths":{},"openIn":"peek","ownerBlockId":null},
          {"id":"vw333333","name":7,"order":"zzzz"},
          {"id":"vw444444","name":"Gallery","layout":"gallery","order":"k","filters":[],"sorts":[],"group":null,"openIn":"peek","ownerBlockId":null},
          {"id":"vw555555","name":"High","layout":"table","order":"zz9","filters":[],"sorts":[],"group":null,"openIn":"peek","ownerBlockId":null},
          {"id":"vw666666","name":"Bad order","layout":"table","order":"BAD","filters":[],"sorts":[],"group":null,"openIn":"peek","ownerBlockId":null},
          {"id":"vw777777","name":"No order","layout":"table","filters":[],"sorts":[],"group":null,"openIn":"peek","ownerBlockId":null}
        ]
        """;

    private static async Task<DatabaseHttpHarness> SeedAsync(string views = Views)
    {
        var h = new DatabaseHttpHarness();
        await h.StartAsync();
        var host = new Note
        {
            NoteId = "host",
            Title = "Tasks page",
            Blocks = [new Block { Type = BlockType.Database, Payload = new DatabasePayload("db-1"), Spans = [InlineSpan.Plain(string.Empty)] }],
        };
        var record = new DatabaseRecord(
            "db-1",
            "host",
            DatabaseNames.PlacementPage,
            string.Empty,
            DatabaseSchemaCodec.DecodeProperties(Properties),
            DatabaseSchemaCodec.DecodeViews(views),
            default,
            default);
        var created = await h.Databases.CreateAsync(record, host, [new NewRow(new Note { NoteId = "r0", Title = string.Empty })]);
        Assert.True(created.IsSuccess, created.ErrorMessage);
        return h;
    }

    /// <summary>Forces the ids the routes mint to come from this list, in order, until disposed.</summary>
    private static IDisposable Candidates(params string[] values)
    {
        var queue = new Queue<string>(values);
        DatabaseSchemaEndpoints.CandidateSource = _ => queue.Count > 0 ? queue.Dequeue() : throw new InvalidOperationException("Out of candidates.");
        return new Reset();
    }

    private sealed class Reset : IDisposable
    {
        public void Dispose() => DatabaseSchemaEndpoints.CandidateSource = null;
    }

    private static StringContent Body(string json) => new(json, Encoding.UTF8, "application/json");

    private static async Task<JsonElement> ReadAsync(HttpResponseMessage response)
    {
        using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return document.RootElement.Clone();
    }

    private static async Task AssertErrorAsync(HttpResponseMessage response, HttpStatusCode status, string code)
    {
        Assert.Equal(status, response.StatusCode);
        Assert.Equal(code, (await ReadAsync(response)).GetProperty("error").GetString());
    }

    private static Task<HttpResponseMessage> PostAsync(DatabaseHttpHarness h, string path, string json = "{}") =>
        h.Client.PostAsync("/api/databases/db-1" + path, Body(json));

    private static Task<HttpResponseMessage> PutAsync(DatabaseHttpHarness h, string path, string json) =>
        h.Client.PutAsync("/api/databases/db-1" + path, Body(json));

    private static Task<HttpResponseMessage> DeleteAsync(DatabaseHttpHarness h, string path) =>
        h.Client.DeleteAsync("/api/databases/db-1" + path);

    private static async Task<JsonElement> GetAsync(DatabaseHttpHarness h) =>
        await ReadAsync(await h.Client.GetAsync("/api/databases/db-1"));

    private static JsonElement View(JsonElement database, string id) =>
        database.GetProperty("views").EnumerateArray().First(v => v.GetProperty("id").GetString() == id);

    private static string[] ViewIds(JsonElement database) =>
        [.. database.GetProperty("views").EnumerateArray().Select(v => v.GetProperty("id").GetString()!)];

    private static string[] ChildIds(JsonElement view, string key) =>
        [.. view.GetProperty(key).EnumerateArray().Select(v => v.GetProperty("id").GetString()!)];

    private static JsonElement Child(JsonElement view, string key, string id) =>
        view.GetProperty(key).EnumerateArray().First(v => v.GetProperty("id").GetString() == id);

    private static bool SameJson(JsonElement a, JsonElement b) =>
        JsonNode.DeepEquals(JsonNode.Parse(a.GetRawText()), JsonNode.Parse(b.GetRawText()));

    private static bool SameJson(JsonElement a, string json) =>
        JsonNode.DeepEquals(JsonNode.Parse(a.GetRawText()), JsonNode.Parse(json));

    private static DateTimeOffset UpdatedAt(JsonElement database) => database.GetProperty("updatedAt").GetDateTimeOffset();

    /// <summary>A refused edit leaves the stored views, as a fresh read returns them, exactly as they were.</summary>
    private static async Task AssertViewsUnchangedAsync(DatabaseHttpHarness h, JsonElement before)
    {
        var after = await GetAsync(h);
        Assert.True(SameJson(before.GetProperty("views"), after.GetProperty("views")));
        Assert.Equal(UpdatedAt(before), UpdatedAt(after));
    }

    /// <summary>What a write answered is what a fresh read returns.</summary>
    private static async Task AssertStoredAsync(DatabaseHttpHarness h, JsonElement answered) =>
        Assert.True(SameJson(answered.GetProperty("views"), (await GetAsync(h)).GetProperty("views")));

    // ---- Adding a view ---------------------------------------------------------------------------

    [Fact]
    public async Task Adding_a_view_puts_it_last_after_every_valid_order_and_stamps_the_edit()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        await Task.Delay(50);

        var response = await PostAsync(h, "/views", """{"name":"Board","layout":"board"}""");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var after = await ReadAsync(response);
        Assert.True(UpdatedAt(after) > UpdatedAt(before));
        var ids = ViewIds(after);
        Assert.Equal(ViewIds(before).Length + 1, ids.Length);
        var added = View(after, ids[^1]);
        Assert.Equal("Board", added.GetProperty("name").GetString());
        Assert.Equal("board", added.GetProperty("layout").GetString());
        Assert.Equal(8, ids[^1].Length);
        Assert.Empty(added.GetProperty("filters").EnumerateArray());
        Assert.Empty(added.GetProperty("sorts").EnumerateArray());
        Assert.Equal(JsonValueKind.Null, added.GetProperty("group").ValueKind);

        // The highest valid order is zz9. The raw view's zzzz, the invalid BAD and the missing order do not count.
        var order = added.GetProperty("order").GetString()!;
        Assert.True(SortKeys.IsValid(order));
        Assert.True(string.CompareOrdinal(order, "zz9") > 0);
        Assert.True(string.CompareOrdinal(order, "zzzz") < 0);

        foreach (var id in ViewIds(before))
            Assert.True(SameJson(View(before, id), View(after, id)), id);
    }

    [Fact]
    public async Task Adding_a_view_refuses_a_layout_that_is_not_table_board_or_list()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PostAsync(h, "/views", """{"name":"x","layout":"gallery"}"""), HttpStatusCode.BadRequest, "database_view_layout");
        await AssertErrorAsync(await PostAsync(h, "/views", """{"name":"x"}"""), HttpStatusCode.BadRequest, "database_view_layout");
        await AssertErrorAsync(await PostAsync(h, "/views", """{"name":"x","layout":"Table"}"""), HttpStatusCode.BadRequest, "database_view_layout");
        await AssertViewsUnchangedAsync(h, before);
    }

    [Fact]
    public async Task Adding_a_view_refuses_a_missing_or_long_name_and_an_unknown_database()
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(await PostAsync(h, "/views", """{"layout":"table"}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PostAsync(h, "/views", $$"""{"name":"{{new string('x', 201)}}","layout":"table"}"""), HttpStatusCode.BadRequest, "invalid_request");
        Assert.Equal(HttpStatusCode.OK, (await PostAsync(h, "/views", """{"name":"","layout":"list"}""")).StatusCode);
        await AssertErrorAsync(
            await h.Client.PostAsync("/api/databases/nope/views", Body("""{"name":"x","layout":"table"}""")),
            HttpStatusCode.NotFound,
            "unknown_database");
    }

    // ---- Editing a view --------------------------------------------------------------------------

    [Fact]
    public async Task Editing_a_view_changes_the_named_keys_keeps_the_rest_and_stamps_the_edit()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        await Task.Delay(50);

        var response = await PutAsync(h, "/views/vw111111", """{"set":{"name":"Renamed","openIn":"page","visible":["title","ghost","num11111"],"layout":"list"}}""");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var after = await ReadAsync(response);
        Assert.True(UpdatedAt(after) > UpdatedAt(before));
        var view = View(after, "vw111111");
        Assert.Equal("Renamed", view.GetProperty("name").GetString());
        Assert.Equal("page", view.GetProperty("openIn").GetString());
        Assert.Equal("list", view.GetProperty("layout").GetString());
        Assert.Equal(["title", "ghost", "num11111"], view.GetProperty("visible").EnumerateArray().Select(v => v.GetString()!));
        Assert.True(SameJson(view.GetProperty("vx"), """{"keep":1}"""));
        Assert.Equal("blk-1", view.GetProperty("ownerBlockId").GetString());
        Assert.True(SameJson(view.GetProperty("filters"), View(before, "vw111111").GetProperty("filters")));
        Assert.True(SameJson(view.GetProperty("sorts"), View(before, "vw111111").GetProperty("sorts")));

        foreach (var id in ViewIds(before).Where(i => i != "vw111111"))
            Assert.True(SameJson(View(before, id), View(after, id)), id);
        var fresh = await GetAsync(h);
        Assert.True(SameJson(after.GetProperty("views"), fresh.GetProperty("views")));
    }

    [Fact]
    public async Task Editing_widths_merges_the_keys_named_and_clearing_empties_the_map()
    {
        await using var h = await SeedAsync();

        var merged = await ReadAsync(await PutAsync(h, "/views/vw111111", """{"set":{"widths":{"txt11111":300,"num11111":90.5}}}"""));
        Assert.True(SameJson(View(merged, "vw111111").GetProperty("widths"), """{"title":200,"txt11111":300,"num11111":90.5}"""));

        var cleared = await ReadAsync(await PutAsync(h, "/views/vw111111", """{"clear":["widths"]}"""));
        Assert.True(SameJson(View(cleared, "vw111111").GetProperty("widths"), "{}"));

        var both = await ReadAsync(await PutAsync(h, "/views/vw111111", """{"set":{"widths":{"title":150}},"clear":["widths"]}"""));
        Assert.True(SameJson(View(both, "vw111111").GetProperty("widths"), """{"title":150}"""));
        await AssertStoredAsync(h, both);
    }

    [Fact]
    public async Task Editing_calcs_merges_the_keys_named_and_clearing_empties_the_map()
    {
        await using var h = await SeedAsync();

        var first = await ReadAsync(await PutAsync(h, "/views/vw111111", """{"set":{"calcs":{"num11111":"sum"}}}"""));
        Assert.True(SameJson(View(first, "vw111111").GetProperty("calcs"), """{"num11111":"sum"}"""));

        var merged = await ReadAsync(await PutAsync(h, "/views/vw111111", """{"set":{"calcs":{"txt11111":"count_all","num11111":"none"}}}"""));
        Assert.True(SameJson(View(merged, "vw111111").GetProperty("calcs"), """{"num11111":"none","txt11111":"count_all"}"""));

        var both = await ReadAsync(await PutAsync(h, "/views/vw111111", """{"set":{"calcs":{"title":"count_all"}},"clear":["calcs"]}"""));
        Assert.True(SameJson(View(both, "vw111111").GetProperty("calcs"), """{"title":"count_all"}"""));

        var cleared = await ReadAsync(await PutAsync(h, "/views/vw111111", """{"clear":["calcs"]}"""));
        Assert.True(SameJson(View(cleared, "vw111111").GetProperty("calcs"), "{}"));
        await AssertStoredAsync(h, cleared);
    }

    [Fact]
    public async Task Editing_showIcon_sets_and_clears_the_flag()
    {
        await using var h = await SeedAsync();

        var shown = await ReadAsync(await PutAsync(h, "/views/vw111111", """{"set":{"showIcon":true}}"""));
        Assert.True(View(shown, "vw111111").GetProperty("showIcon").GetBoolean());
        var hidden = await ReadAsync(await PutAsync(h, "/views/vw111111", """{"set":{"showIcon":false}}"""));
        Assert.False(View(hidden, "vw111111").GetProperty("showIcon").GetBoolean());

        var cleared = await ReadAsync(await PutAsync(h, "/views/vw111111", """{"clear":["showIcon"]}"""));
        Assert.False(View(cleared, "vw111111").TryGetProperty("showIcon", out _));
        await AssertStoredAsync(h, cleared);
    }

    [Fact]
    public async Task Clearing_sorts_or_filters_empties_that_list_and_leaves_the_rest()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        var noSorts = await ReadAsync(await PutAsync(h, "/views/vw111111", """{"clear":["sorts"]}"""));
        Assert.True(SameJson(View(noSorts, "vw111111").GetProperty("sorts"), "[]"));
        Assert.True(SameJson(View(noSorts, "vw111111").GetProperty("filters"), View(before, "vw111111").GetProperty("filters")));

        var none = await ReadAsync(await PutAsync(h, "/views/vw111111", """{"clear":["filters"]}"""));
        Assert.True(SameJson(View(none, "vw111111").GetProperty("filters"), "[]"));
        Assert.True(SameJson(View(none, "vw111111").GetProperty("group"), View(before, "vw111111").GetProperty("group")));
        await AssertStoredAsync(h, none);
    }

    [Fact]
    public async Task Clearing_keys_a_view_does_not_have_changes_nothing()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        var after = await ReadAsync(await PutAsync(h, "/views/vw777777", """{"clear":["calcs","filters","sorts"]}"""));

        Assert.Equal(UpdatedAt(before), UpdatedAt(after));
        Assert.True(SameJson(View(before, "vw777777"), View(after, "vw777777")));
    }

    [Theory]
    [InlineData("""{"set":{"calcs":{"num11111":3}}}""")]
    [InlineData("""{"set":{"calcs":{"num11111":""}}}""")]
    [InlineData("""{"set":{"calcs":{"":"sum"}}}""")]
    [InlineData("""{"set":{"calcs":["sum"]}}""")]
    [InlineData("""{"set":{"calcs":null}}""")]
    [InlineData("""{"set":{"showIcon":"yes"}}""")]
    [InlineData("""{"set":{"showIcon":null}}""")]
    [InlineData("""{"set":{"sorts":[]}}""")]
    public async Task Editing_calcs_and_showIcon_refuse_a_bad_body_and_change_nothing(string json)
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PutAsync(h, "/views/vw111111", json), HttpStatusCode.BadRequest, "invalid_request");
        await AssertViewsUnchangedAsync(h, before);
    }

    [Theory]
    [InlineData("""{"set":{"widths":{"title":39}}}""")]
    [InlineData("""{"set":{"widths":{"title":2001}}}""")]
    [InlineData("""{"set":{"widths":{"title":"wide"}}}""")]
    [InlineData("""{"set":{"widths":[1]}}""")]
    [InlineData("""{"set":{"visible":["title","title"]}}""")]
    [InlineData("""{"set":{"visible":[1]}}""")]
    [InlineData("""{"set":{"visible":"title"}}""")]
    [InlineData("""{"set":{"openIn":"window"}}""")]
    [InlineData("""{"set":{"name":null}}""")]
    [InlineData("""{"set":{"order":"a"}}""")]
    [InlineData("""{"set":{"group":{"propertyId":"txt11111","extra":1}}}""")]
    [InlineData("""{"set":{"group":{"hideEmpty":true}}}""")]
    [InlineData("""{"set":{"group":{"propertyId":"txt11111","hidden":"none"}}}""")]
    [InlineData("""{"set":{"group":{"propertyId":"txt11111","hidden":["none","none"]}}}""")]
    [InlineData("""{"set":{"group":{"propertyId":"txt11111","hidden":[""]}}}""")]
    [InlineData("""{"set":{"group":null}}""")]
    [InlineData("""{"clear":["name"]}""")]
    public async Task Editing_a_view_refuses_a_bad_body_and_changes_nothing(string json)
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PutAsync(h, "/views/vw111111", json), HttpStatusCode.BadRequest, "invalid_request");
        await AssertViewsUnchangedAsync(h, before);
    }

    [Fact]
    public async Task Visible_and_widths_refuse_an_empty_or_long_id_and_more_than_1000_entries()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        var tooMany = string.Join(",", Enumerable.Range(0, 1001).Select(i => $"\"p{i}\""));
        var tooManyWidths = string.Join(",", Enumerable.Range(0, 1001).Select(i => $"\"p{i}\":100"));
        var long201 = new string('x', 201);

        await AssertErrorAsync(await PutAsync(h, "/views/vw111111", """{"set":{"visible":[""]}}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/views/vw111111", $$$"""{"set":{"visible":["{{{long201}}}"]}}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/views/vw111111", $$$"""{"set":{"visible":[{{{tooMany}}}]}}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/views/vw111111", """{"set":{"widths":{"":100}}}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/views/vw111111", "{\"set\":{\"widths\":{\"" + long201 + "\":100}}}"), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/views/vw111111", "{\"set\":{\"widths\":{" + tooManyWidths + "}}}"), HttpStatusCode.BadRequest, "invalid_request");
        await AssertViewsUnchangedAsync(h, before);
    }

    [Fact]
    public async Task Editing_a_view_refuses_a_layout_that_is_not_table_board_or_list()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PutAsync(h, "/views/vw111111", """{"set":{"layout":"gallery"}}"""), HttpStatusCode.BadRequest, "database_view_layout");
        await AssertViewsUnchangedAsync(h, before);
    }

    [Fact]
    public async Task Group_is_replaced_whole_and_clear_removes_it()
    {
        await using var h = await SeedAsync();

        var replaced = await ReadAsync(await PutAsync(h, "/views/vw111111", """{"set":{"group":{"propertyId":"num11111"}}}"""));
        Assert.True(SameJson(View(replaced, "vw111111").GetProperty("group"), """{"propertyId":"num11111"}"""));

        var hidden = await ReadAsync(await PutAsync(h, "/views/vw111111", """{"set":{"group":{"propertyId":"title","hideEmpty":false}}}"""));
        Assert.True(SameJson(View(hidden, "vw111111").GetProperty("group"), """{"propertyId":"title","hideEmpty":false}"""));

        var columns = await ReadAsync(await PutAsync(h, "/views/vw111111", """{"set":{"group":{"propertyId":"title","hidden":["none","opt:o1"]}}}"""));
        Assert.True(SameJson(View(columns, "vw111111").GetProperty("group"), """{"propertyId":"title","hidden":["none","opt:o1"]}"""));
        await AssertStoredAsync(h, columns);

        var cleared = await ReadAsync(await PutAsync(h, "/views/vw111111", """{"clear":["group","visible"]}"""));
        Assert.Equal(JsonValueKind.Null, View(cleared, "vw111111").GetProperty("group").ValueKind);
        Assert.False(View(cleared, "vw111111").TryGetProperty("visible", out _));
        await AssertStoredAsync(h, cleared);
    }

    [Fact]
    public async Task Group_needs_a_property_that_exists_and_is_neither_raw_nor_deleted()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PutAsync(h, "/views/vw111111", """{"set":{"group":{"propertyId":"nope1234"}}}"""), HttpStatusCode.NotFound, "unknown_property");
        await AssertErrorAsync(await PutAsync(h, "/views/vw111111", """{"set":{"group":{"propertyId":"raw11111"}}}"""), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertErrorAsync(await PutAsync(h, "/views/vw111111", """{"set":{"group":{"propertyId":"del11111"}}}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertViewsUnchangedAsync(h, before);
    }

    [Fact]
    public async Task A_view_with_an_unknown_layout_refuses_a_layout_change_but_accepts_a_rename()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PutAsync(h, "/views/vw444444", """{"set":{"layout":"table"}}"""), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertViewsUnchangedAsync(h, before);

        var renamed = await ReadAsync(await PutAsync(h, "/views/vw444444", """{"set":{"name":"Photos","openIn":"page"}}"""));
        var view = View(renamed, "vw444444");
        Assert.Equal("Photos", view.GetProperty("name").GetString());
        Assert.Equal("gallery", view.GetProperty("layout").GetString());
    }

    [Fact]
    public async Task Editing_a_raw_view_is_refused_and_every_raw_sibling_stays_as_stored()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PutAsync(h, "/views/vw333333", """{"set":{"name":"x"}}"""), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertViewsUnchangedAsync(h, before);

        var edited = await ReadAsync(await PutAsync(h, "/views/vw222222", """{"set":{"name":"Everything"}}"""));
        Assert.True(SameJson(View(before, "vw333333"), View(edited, "vw333333")));
        Assert.Equal(ViewIds(before), ViewIds(edited));
    }

    [Fact]
    public async Task Editing_a_view_answers_404_for_an_unknown_view_or_database()
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(await PutAsync(h, "/views/nope1234", """{"set":{"name":"x"}}"""), HttpStatusCode.NotFound, "unknown_view");
        await AssertErrorAsync(
            await h.Client.PutAsync("/api/databases/nope/views/vw111111", Body("""{"set":{"name":"x"}}""")),
            HttpStatusCode.NotFound,
            "unknown_database");
    }

    // ---- Deleting a view -------------------------------------------------------------------------

    [Fact]
    public async Task Deleting_a_view_removes_it_and_stamps_the_edit()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        await Task.Delay(50);

        var response = await DeleteAsync(h, "/views/vw222222");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var after = await ReadAsync(response);
        Assert.True(UpdatedAt(after) > UpdatedAt(before));
        Assert.Equal(ViewIds(before).Where(i => i != "vw222222"), ViewIds(after));
        Assert.True(SameJson(View(before, "vw333333"), View(after, "vw333333")));
        await AssertStoredAsync(h, after);
    }

    [Fact]
    public async Task Deleting_a_view_answers_404_and_refuses_a_raw_view()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await DeleteAsync(h, "/views/nope1234"), HttpStatusCode.NotFound, "unknown_view");
        await AssertErrorAsync(await DeleteAsync(h, "/views/vw333333"), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertViewsUnchangedAsync(h, before);
    }

    [Fact]
    public async Task The_last_view_rule_counts_only_decoded_views_with_a_known_layout()
    {
        const string views =
            """
            [
              {"id":"vw111111","name":"A","layout":"table","order":"i"},
              {"id":"vw333333","name":7},
              {"id":"vw444444","name":"Gallery","layout":"gallery","order":"k"}
            ]
            """;
        await using var h = await SeedAsync(views);
        var before = await GetAsync(h);

        await AssertErrorAsync(await DeleteAsync(h, "/views/vw111111"), HttpStatusCode.Conflict, "database_last_view");
        await AssertViewsUnchangedAsync(h, before);

        var withoutGallery = await ReadAsync(await DeleteAsync(h, "/views/vw444444"));
        Assert.Equal(["vw111111", "vw333333"], ViewIds(withoutGallery));
        await AssertErrorAsync(await DeleteAsync(h, "/views/vw111111"), HttpStatusCode.Conflict, "database_last_view");
    }

    [Fact]
    public async Task A_database_with_two_known_views_can_lose_one_but_not_both()
    {
        const string views =
            """
            [
              {"id":"vw111111","name":"A","layout":"table","order":"i"},
              {"id":"vw222222","name":"B","layout":"board","order":"j"}
            ]
            """;
        await using var h = await SeedAsync(views);

        Assert.Equal(HttpStatusCode.OK, (await DeleteAsync(h, "/views/vw111111")).StatusCode);
        await AssertErrorAsync(await DeleteAsync(h, "/views/vw222222"), HttpStatusCode.Conflict, "database_last_view");
    }

    // ---- Duplicating a view ----------------------------------------------------------------------

    /// <summary>The readable views as the tabs order them: by key, a missing one first.</summary>
    private static string[] TabOrder(JsonElement database) =>
        [.. database.GetProperty("views").EnumerateArray()
            .Where(v => v.GetProperty("name").ValueKind == JsonValueKind.String)
            .OrderBy(v => v.TryGetProperty("order", out var order) ? order.GetString() ?? "" : "", StringComparer.Ordinal)
            .Select(v => v.GetProperty("id").GetString()!)];

    private static Dictionary<string, string?> Orders(JsonElement database) =>
        database.GetProperty("views").EnumerateArray()
            .ToDictionary(v => v.GetProperty("id").GetString()!, v => v.TryGetProperty("order", out var order) ? order.GetString() : null);

    [Fact]
    public async Task Moving_a_view_changes_only_its_own_order()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        var after = await ReadAsync(await PutAsync(h, "/views/vw555555/position", """{"afterViewId":"vw111111"}"""));

        Assert.Equal(["vw777777", "vw666666", "vw111111", "vw555555", "vw222222", "vw444444"], TabOrder(after));
        Assert.Equal(ViewIds(before), ViewIds(after));
        Assert.Equal(
            Orders(before).Where(pair => pair.Key != "vw555555"),
            Orders(after).Where(pair => pair.Key != "vw555555"));

        var last = await ReadAsync(await PutAsync(h, "/views/vw111111/position", """{"afterViewId":"vw444444"}"""));
        Assert.Equal(["vw777777", "vw666666", "vw555555", "vw222222", "vw444444", "vw111111"], TabOrder(last));
        await AssertStoredAsync(h, last);
    }

    [Theory]
    [InlineData("{}", new[] { "vw444444", "vw777777", "vw666666", "vw111111", "vw222222", "vw555555" })]
    [InlineData("""{"afterViewId":"vw777777"}""", new[] { "vw777777", "vw444444", "vw666666", "vw111111", "vw222222", "vw555555" })]
    [InlineData("""{"afterViewId":"vw666666"}""", new[] { "vw777777", "vw666666", "vw444444", "vw111111", "vw222222", "vw555555" })]
    public async Task Moving_a_view_beside_one_with_no_usable_order_gives_every_readable_view_a_new_one(string body, string[] expected)
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        var after = await ReadAsync(await PutAsync(h, "/views/vw444444/position", body));

        Assert.Equal(expected, TabOrder(after));
        Assert.All(Orders(after).Where(pair => pair.Key != "vw333333"), pair => Assert.True(SortKeys.IsValid(pair.Value)));
        Assert.True(SameJson(View(before, "vw333333"), View(after, "vw333333")));
        await AssertStoredAsync(h, after);
    }

    [Fact]
    public async Task Moving_a_view_between_two_with_the_same_order_gives_them_new_ones()
    {
        await using var h = await SeedAsync("""
            [
              {"id":"vw111111","name":"A","layout":"table","order":"i"},
              {"id":"vw222222","name":"B","layout":"table","order":"i"},
              {"id":"vw333333","name":"C","layout":"table","order":"k"}
            ]
            """);

        var after = await ReadAsync(await PutAsync(h, "/views/vw333333/position", """{"afterViewId":"vw111111"}"""));

        Assert.Equal(["vw111111", "vw333333", "vw222222"], TabOrder(after));
    }

    [Fact]
    public async Task Moving_a_view_refuses_itself_unknown_ids_and_views_this_version_cannot_read()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PutAsync(h, "/views/vw111111/position", """{"afterViewId":"vw111111"}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/views/vw111111/position", """{"afterViewId":"nope1234"}"""), HttpStatusCode.NotFound, "unknown_view");
        await AssertErrorAsync(await PutAsync(h, "/views/nope1234/position", "{}"), HttpStatusCode.NotFound, "unknown_view");
        await AssertErrorAsync(await PutAsync(h, "/views/vw333333/position", "{}"), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertErrorAsync(await PutAsync(h, "/views/vw111111/position", """{"afterViewId":"vw333333"}"""), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertViewsUnchangedAsync(h, before);
    }

    [Fact]
    public async Task Moving_a_view_answers_the_orders_it_replaced()
    {
        await using var h = await SeedAsync();

        var after = await ReadAsync(await PutAsync(h, "/views/vw555555/position", """{"afterViewId":"vw111111"}"""));

        var view = Assert.Single(after.GetProperty("previous").GetProperty("views").EnumerateArray());
        Assert.Equal("vw555555", view.GetProperty("id").GetString());
        Assert.Equal("""{"order":"zz9"}""", view.GetProperty("fields").GetRawText());

        var order = View(after, "vw555555").GetProperty("order").GetString();
        var undone = await ReadAsync(await PostAsync(h, "/schema/restore", $$$"""
            {"changes":[{"kind":"view","viewId":"vw555555","expect":{"order":"{{{order}}}"},"set":{"order":"zz9"}}]}
            """));
        Assert.Equal("vw555555", TabOrder(undone.GetProperty("database"))[^1]);
    }

    [Fact]
    public async Task Duplicating_a_view_copies_filters_and_sorts_under_new_ids_and_drops_the_owner_block()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        await Task.Delay(50);

        // Each list starts with ids that are taken, so the generator has to skip them.
        using var _ = Candidates(
            "vw111111", "cpyview1", "cpyview1",
            "flt11111", "rawf1111", "newflt01", "newflt01", "newflt02", "newflt03", "newflt01",
            "srt11111", "raws1111", "newsrt01", "newsrt02", "newsrt03");
        var response = await PostAsync(h, "/views/vw111111/duplicate");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var after = await ReadAsync(response);
        Assert.True(UpdatedAt(after) > UpdatedAt(before));
        Assert.Equal("cpyview1", ViewIds(after)[^1]);
        var source = View(before, "vw111111");
        var copy = View(after, "cpyview1");

        Assert.True(SameJson(source, View(after, "vw111111")));
        Assert.Equal("Table", copy.GetProperty("name").GetString());
        Assert.Equal("table", copy.GetProperty("layout").GetString());
        Assert.Equal(JsonValueKind.Null, copy.GetProperty("ownerBlockId").ValueKind);
        Assert.True(SameJson(copy.GetProperty("visible"), source.GetProperty("visible")));
        Assert.True(SameJson(copy.GetProperty("widths"), source.GetProperty("widths")));
        Assert.True(SameJson(copy.GetProperty("group"), source.GetProperty("group")));
        Assert.Equal(["vw777777", "vw666666", "vw111111", "cpyview1", "vw222222", "vw444444", "vw555555"], TabOrder(after));

        Assert.Equal(["newflt01", "newflt02", "newflt03"], ChildIds(copy, "filters"));
        Assert.Equal(["newsrt01", "newsrt02", "newsrt03"], ChildIds(copy, "sorts"));
        AssertCopied(source.GetProperty("filters"), copy.GetProperty("filters"));
        AssertCopied(source.GetProperty("sorts"), copy.GetProperty("sorts"));
        Assert.Equal("me", copy.GetProperty("filters")[1].GetProperty("keep").GetString());
        Assert.Equal(5, copy.GetProperty("sorts")[1].GetProperty("direction").GetInt32());

        var ids = new HashSet<string>();
        foreach (var view in after.GetProperty("views").EnumerateArray())
        {
            Assert.True(ids.Add(view.GetProperty("id").GetString()!));
            foreach (var key in new[] { "filters", "sorts" })
            {
                if (view.TryGetProperty(key, out var list))
                {
                    foreach (var child in list.EnumerateArray())
                        Assert.True(ids.Add(child.GetProperty("id").GetString()!));
                }
            }
        }

        await AssertStoredAsync(h, after);
        var stored = View(await GetAsync(h), "cpyview1");
        AssertCopied(source.GetProperty("filters"), stored.GetProperty("filters"));
        AssertCopied(source.GetProperty("sorts"), stored.GetProperty("sorts"));
    }

    /// <summary>The copy holds every key of the source's list, in order, except that the ids differ.</summary>
    private static void AssertCopied(JsonElement source, JsonElement copy)
    {
        Assert.Equal(source.GetArrayLength(), copy.GetArrayLength());
        for (var i = 0; i < source.GetArrayLength(); i++)
        {
            var expected = JsonNode.Parse(source[i].GetRawText())!.AsObject();
            var actual = JsonNode.Parse(copy[i].GetRawText())!.AsObject();
            Assert.NotEqual(expected["id"]!.GetValue<string>(), actual["id"]!.GetValue<string>());
            expected.Remove("id");
            actual.Remove("id");
            Assert.True(JsonNode.DeepEquals(expected, actual), $"element {i}");
        }
    }

    [Fact]
    public async Task Duplicating_answers_404_and_refuses_a_raw_source()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PostAsync(h, "/views/nope1234/duplicate"), HttpStatusCode.NotFound, "unknown_view");
        await AssertErrorAsync(await PostAsync(h, "/views/vw333333/duplicate"), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertViewsUnchangedAsync(h, before);
    }

    // ---- Filters ---------------------------------------------------------------------------------

    [Fact]
    public async Task Adding_a_filter_appends_it_with_a_minted_id_and_keeps_the_value_as_sent()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        await Task.Delay(50);

        var response = await PostAsync(h, "/views/vw222222/filters", """{"propertyId":"num11111","condition":"gt","value":{"n":[1,2.5]}}""");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var after = await ReadAsync(response);
        Assert.True(UpdatedAt(after) > UpdatedAt(before));
        var filters = View(after, "vw222222").GetProperty("filters");
        Assert.Equal(1, filters.GetArrayLength());
        Assert.Equal(8, filters[0].GetProperty("id").GetString()!.Length);
        Assert.Equal("num11111", filters[0].GetProperty("propertyId").GetString());
        Assert.Equal("gt", filters[0].GetProperty("condition").GetString());
        Assert.True(SameJson(filters[0].GetProperty("value"), """{"n":[1,2.5]}"""));

        var second = await ReadAsync(await PostAsync(h, "/views/vw222222/filters", """{"propertyId":"title","condition":"is_empty"}"""));
        var two = View(second, "vw222222").GetProperty("filters");
        Assert.Equal(2, two.GetArrayLength());
        Assert.False(two[1].TryGetProperty("value", out _));
        Assert.Equal("title", two[1].GetProperty("propertyId").GetString());
        Assert.True(SameJson(View(before, "vw111111"), View(second, "vw111111")));
        await AssertStoredAsync(h, second);
    }

    [Fact]
    public async Task Adding_a_filter_mints_an_id_that_avoids_every_taken_one()
    {
        await using var h = await SeedAsync();

        using var _ = Candidates("flt11111", "rawf1111", "vw111111", "title", "newflt01");
        var after = await ReadAsync(await PostAsync(h, "/views/vw222222/filters", """{"propertyId":"title","condition":"is_empty"}"""));

        Assert.Equal(["newflt01"], ChildIds(View(after, "vw222222"), "filters"));
    }

    [Theory]
    [InlineData("""{"propertyId":"txt11111","condition":"contains","value":null}""")]
    [InlineData("""{"propertyId":"txt11111","condition":""}""")]
    [InlineData("""{"propertyId":"txt11111"}""")]
    [InlineData("""{"condition":"contains"}""")]
    [InlineData("""{"propertyId":" ","condition":"contains"}""")]
    public async Task Adding_a_filter_refuses_a_bad_body(string json)
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PostAsync(h, "/views/vw111111/filters", json), HttpStatusCode.BadRequest, "invalid_request");
        await AssertViewsUnchangedAsync(h, before);
    }

    [Fact]
    public async Task A_filter_condition_is_at_most_32_characters_and_a_value_at_most_4_kb()
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(
            await PostAsync(h, "/views/vw111111/filters", $$"""{"propertyId":"txt11111","condition":"{{new string('c', 33)}}"}"""),
            HttpStatusCode.BadRequest,
            "invalid_request");
        await AssertErrorAsync(
            await PostAsync(h, "/views/vw111111/filters", $$"""{"propertyId":"txt11111","condition":"contains","value":"{{new string('v', 4100)}}"}"""),
            HttpStatusCode.BadRequest,
            "invalid_request");

        var kept = await PostAsync(h, "/views/vw111111/filters", $$"""{"propertyId":"txt11111","condition":"{{new string('c', 32)}}","value":"{{new string('v', 4000)}}"}""");
        Assert.Equal(HttpStatusCode.OK, kept.StatusCode);
    }

    [Fact]
    public async Task A_filter_needs_a_property_that_exists_and_is_neither_raw_nor_deleted_but_title_is_allowed()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PostAsync(h, "/views/vw111111/filters", """{"propertyId":"nope1234","condition":"is_empty"}"""), HttpStatusCode.NotFound, "unknown_property");
        await AssertErrorAsync(await PostAsync(h, "/views/vw111111/filters", """{"propertyId":"raw11111","condition":"is_empty"}"""), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertErrorAsync(await PostAsync(h, "/views/vw111111/filters", """{"propertyId":"del11111","condition":"is_empty"}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertViewsUnchangedAsync(h, before);

        Assert.Equal(HttpStatusCode.OK, (await PostAsync(h, "/views/vw111111/filters", """{"propertyId":"title","condition":"is_empty"}""")).StatusCode);
    }

    [Fact]
    public async Task Adding_a_filter_answers_404_for_an_unknown_view_and_refuses_a_raw_view()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PostAsync(h, "/views/nope1234/filters", """{"propertyId":"title","condition":"is_empty"}"""), HttpStatusCode.NotFound, "unknown_view");
        await AssertErrorAsync(await PostAsync(h, "/views/vw333333/filters", """{"propertyId":"title","condition":"is_empty"}"""), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertViewsUnchangedAsync(h, before);
    }

    [Fact]
    public async Task Editing_a_filter_changes_the_named_keys_and_keeps_the_extra_keys()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        await Task.Delay(50);

        var response = await PutAsync(h, "/views/vw111111/filters/flt11111", """{"set":{"propertyId":"num11111","condition":"equals","value":[3]}}""");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var after = await ReadAsync(response);
        Assert.True(UpdatedAt(after) > UpdatedAt(before));
        var filter = Child(View(after, "vw111111"), "filters", "flt11111");
        Assert.Equal("num11111", filter.GetProperty("propertyId").GetString());
        Assert.Equal("equals", filter.GetProperty("condition").GetString());
        Assert.True(SameJson(filter.GetProperty("value"), "[3]"));
        Assert.Equal(1, filter.GetProperty("fx").GetInt32());
        Assert.Equal(["flt11111", "rawf1111", "flt33333"], ChildIds(View(after, "vw111111"), "filters"));
        Assert.True(SameJson(Child(View(before, "vw111111"), "filters", "rawf1111"), Child(View(after, "vw111111"), "filters", "rawf1111")));
        Assert.True(SameJson(Child(View(before, "vw111111"), "filters", "flt33333"), Child(View(after, "vw111111"), "filters", "flt33333")));
        await AssertStoredAsync(h, after);
    }

    [Fact]
    public async Task Clearing_a_filter_value_removes_it_and_a_key_in_both_ends_up_set()
    {
        await using var h = await SeedAsync();

        var cleared = await ReadAsync(await PutAsync(h, "/views/vw111111/filters/flt11111", """{"clear":["value"]}"""));
        Assert.False(Child(View(cleared, "vw111111"), "filters", "flt11111").TryGetProperty("value", out _));
        Assert.Equal(1, Child(View(cleared, "vw111111"), "filters", "flt11111").GetProperty("fx").GetInt32());
        await AssertStoredAsync(h, cleared);

        var both = await ReadAsync(await PutAsync(h, "/views/vw111111/filters/flt11111", """{"set":{"value":"b"},"clear":["value"]}"""));
        Assert.Equal("b", Child(View(both, "vw111111"), "filters", "flt11111").GetProperty("value").GetString());
        await AssertStoredAsync(h, both);
    }

    [Theory]
    [InlineData("""{"set":{"value":null}}""")]
    [InlineData("""{"set":{"condition":""}}""")]
    [InlineData("""{"set":{"condition":"123456789012345678901234567890123"}}""")]
    [InlineData("""{"set":{"propertyId":""}}""")]
    [InlineData("""{"set":{"propertyId":5}}""")]
    [InlineData("""{"set":{"id":"zzzzzzzz"}}""")]
    [InlineData("""{"clear":["condition"]}""")]
    public async Task Editing_a_filter_refuses_a_bad_body(string json)
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PutAsync(h, "/views/vw111111/filters/flt11111", json), HttpStatusCode.BadRequest, "invalid_request");
        await AssertViewsUnchangedAsync(h, before);
    }

    [Fact]
    public async Task Editing_a_filter_checks_the_property_and_the_ids()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PutAsync(h, "/views/vw111111/filters/flt11111", """{"set":{"propertyId":"nope1234"}}"""), HttpStatusCode.NotFound, "unknown_property");
        await AssertErrorAsync(await PutAsync(h, "/views/vw111111/filters/flt11111", """{"set":{"propertyId":"del11111"}}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/views/vw111111/filters/nope1234", """{"set":{"condition":"x"}}"""), HttpStatusCode.NotFound, "unknown_filter");
        await AssertErrorAsync(await PutAsync(h, "/views/nope1234/filters/flt11111", """{"set":{"condition":"x"}}"""), HttpStatusCode.NotFound, "unknown_view");
        await AssertErrorAsync(await PutAsync(h, "/views/vw333333/filters/flt11111", """{"set":{"condition":"x"}}"""), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertViewsUnchangedAsync(h, before);
    }

    [Fact]
    public async Task A_raw_filter_is_refused_as_a_target_and_its_siblings_stay_as_stored()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PutAsync(h, "/views/vw111111/filters/rawf1111", """{"set":{"condition":"x"}}"""), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertErrorAsync(await DeleteAsync(h, "/views/vw111111/filters/rawf1111"), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertViewsUnchangedAsync(h, before);

        var edited = await ReadAsync(await PutAsync(h, "/views/vw111111/filters/flt33333", """{"set":{"condition":"is_not_empty"}}"""));
        Assert.True(SameJson(Child(View(before, "vw111111"), "filters", "rawf1111"), Child(View(edited, "vw111111"), "filters", "rawf1111")));
        Assert.True(SameJson(View(before, "vw111111").GetProperty("sorts"), View(edited, "vw111111").GetProperty("sorts")));
    }

    [Fact]
    public async Task Deleting_a_filter_removes_only_that_filter()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        await Task.Delay(50);

        var response = await DeleteAsync(h, "/views/vw111111/filters/flt11111");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var after = await ReadAsync(response);
        Assert.True(UpdatedAt(after) > UpdatedAt(before));
        Assert.Equal(["rawf1111", "flt33333"], ChildIds(View(after, "vw111111"), "filters"));
        Assert.True(SameJson(Child(View(before, "vw111111"), "filters", "rawf1111"), Child(View(after, "vw111111"), "filters", "rawf1111")));

        await AssertErrorAsync(await DeleteAsync(h, "/views/vw111111/filters/flt11111"), HttpStatusCode.NotFound, "unknown_filter");
        await AssertErrorAsync(await DeleteAsync(h, "/views/nope1234/filters/flt33333"), HttpStatusCode.NotFound, "unknown_view");
    }

    // ---- Sorts -----------------------------------------------------------------------------------

    [Fact]
    public async Task Adding_a_sort_appends_it_with_a_minted_id_and_stamps_the_edit()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        await Task.Delay(50);

        var response = await PostAsync(h, "/views/vw111111/sorts", """{"propertyId":"num11111","direction":"desc"}""");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var after = await ReadAsync(response);
        Assert.True(UpdatedAt(after) > UpdatedAt(before));
        var sorts = View(after, "vw111111").GetProperty("sorts");
        Assert.Equal(4, sorts.GetArrayLength());
        Assert.Equal(["srt11111", "raws1111", "srt33333"], ChildIds(View(after, "vw111111"), "sorts").Take(3));
        Assert.Equal("num11111", sorts[3].GetProperty("propertyId").GetString());
        Assert.Equal("desc", sorts[3].GetProperty("direction").GetString());
        Assert.Equal(8, sorts[3].GetProperty("id").GetString()!.Length);
        Assert.True(SameJson(sorts[1], Child(View(before, "vw111111"), "sorts", "raws1111")));
        await AssertStoredAsync(h, after);
    }

    [Theory]
    [InlineData("""{"propertyId":"txt11111","direction":"up"}""")]
    [InlineData("""{"propertyId":"txt11111"}""")]
    [InlineData("""{"direction":"asc"}""")]
    public async Task Adding_a_sort_refuses_a_bad_body(string json)
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PostAsync(h, "/views/vw111111/sorts", json), HttpStatusCode.BadRequest, "invalid_request");
        await AssertViewsUnchangedAsync(h, before);
    }

    [Fact]
    public async Task A_sort_needs_a_property_that_exists_and_is_neither_raw_nor_deleted()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PostAsync(h, "/views/vw111111/sorts", """{"propertyId":"nope1234","direction":"asc"}"""), HttpStatusCode.NotFound, "unknown_property");
        await AssertErrorAsync(await PostAsync(h, "/views/vw111111/sorts", """{"propertyId":"raw11111","direction":"asc"}"""), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertErrorAsync(await PostAsync(h, "/views/vw111111/sorts", """{"propertyId":"del11111","direction":"asc"}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PostAsync(h, "/views/nope1234/sorts", """{"propertyId":"title","direction":"asc"}"""), HttpStatusCode.NotFound, "unknown_view");
        await AssertErrorAsync(await PostAsync(h, "/views/vw333333/sorts", """{"propertyId":"title","direction":"asc"}"""), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertViewsUnchangedAsync(h, before);

        Assert.Equal(HttpStatusCode.OK, (await PostAsync(h, "/views/vw111111/sorts", """{"propertyId":"title","direction":"asc"}""")).StatusCode);
    }

    [Fact]
    public async Task Editing_a_sort_changes_the_named_keys_and_keeps_the_extra_keys()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        var after = await ReadAsync(await PutAsync(h, "/views/vw111111/sorts/srt11111", """{"set":{"propertyId":"num11111","direction":"desc"}}"""));

        var sort = Child(View(after, "vw111111"), "sorts", "srt11111");
        Assert.Equal("num11111", sort.GetProperty("propertyId").GetString());
        Assert.Equal("desc", sort.GetProperty("direction").GetString());
        Assert.Equal(1, sort.GetProperty("sx").GetInt32());
        Assert.True(SameJson(Child(View(before, "vw111111"), "sorts", "raws1111"), Child(View(after, "vw111111"), "sorts", "raws1111")));
        Assert.True(SameJson(Child(View(before, "vw111111"), "sorts", "srt33333"), Child(View(after, "vw111111"), "sorts", "srt33333")));
        await AssertStoredAsync(h, after);
    }

    [Theory]
    [InlineData("""{"set":{"direction":"sideways"}}""")]
    [InlineData("""{"set":{"direction":null}}""")]
    [InlineData("""{"set":{"propertyId":""}}""")]
    [InlineData("""{"set":{"order":1}}""")]
    [InlineData("""{"clear":["direction"]}""")]
    public async Task Editing_a_sort_refuses_a_bad_body(string json)
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PutAsync(h, "/views/vw111111/sorts/srt11111", json), HttpStatusCode.BadRequest, "invalid_request");
        await AssertViewsUnchangedAsync(h, before);
    }

    [Fact]
    public async Task A_raw_sort_is_refused_as_a_target_and_its_siblings_stay_as_stored()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PutAsync(h, "/views/vw111111/sorts/raws1111", """{"set":{"direction":"asc"}}"""), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertErrorAsync(await PutAsync(h, "/views/vw111111/sorts/raws1111/position", "{}"), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertErrorAsync(await DeleteAsync(h, "/views/vw111111/sorts/raws1111"), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertErrorAsync(await PutAsync(h, "/views/vw111111/sorts/srt11111", """{"set":{"propertyId":"del11111"}}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/views/vw111111/sorts/nope1234", """{"set":{"direction":"asc"}}"""), HttpStatusCode.NotFound, "unknown_sort");
        await AssertViewsUnchangedAsync(h, before);
    }

    [Fact]
    public async Task Moving_a_sort_places_it_after_another_or_at_the_start_and_keeps_raw_siblings()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        await Task.Delay(50);

        var response = await PutAsync(h, "/views/vw111111/sorts/srt11111/position", """{"afterSortId":"srt33333"}""");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var after = await ReadAsync(response);
        Assert.True(UpdatedAt(after) > UpdatedAt(before));
        Assert.Equal(["raws1111", "srt33333", "srt11111"], ChildIds(View(after, "vw111111"), "sorts"));
        Assert.True(SameJson(Child(View(before, "vw111111"), "sorts", "srt11111"), Child(View(after, "vw111111"), "sorts", "srt11111")));
        Assert.True(SameJson(Child(View(before, "vw111111"), "sorts", "raws1111"), Child(View(after, "vw111111"), "sorts", "raws1111")));

        var atStart = await ReadAsync(await PutAsync(h, "/views/vw111111/sorts/srt33333/position", "{}"));
        Assert.Equal(["srt33333", "raws1111", "srt11111"], ChildIds(View(atStart, "vw111111"), "sorts"));
        await AssertStoredAsync(h, atStart);

        var afterRaw = await ReadAsync(await PutAsync(h, "/views/vw111111/sorts/srt11111/position", """{"afterSortId":"raws1111"}"""));
        Assert.Equal(["srt33333", "raws1111", "srt11111"], ChildIds(View(afterRaw, "vw111111"), "sorts"));
        await AssertStoredAsync(h, afterRaw);
    }

    [Fact]
    public async Task Moving_a_sort_refuses_itself_and_unknown_ids()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PutAsync(h, "/views/vw111111/sorts/srt11111/position", """{"afterSortId":"srt11111"}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/views/vw111111/sorts/srt11111/position", """{"afterSortId":"nope1234"}"""), HttpStatusCode.NotFound, "unknown_sort");
        await AssertErrorAsync(await PutAsync(h, "/views/vw111111/sorts/nope1234/position", "{}"), HttpStatusCode.NotFound, "unknown_sort");
        await AssertErrorAsync(await PutAsync(h, "/views/nope1234/sorts/srt11111/position", "{}"), HttpStatusCode.NotFound, "unknown_view");
        await AssertErrorAsync(await PutAsync(h, "/views/vw333333/sorts/srt11111/position", "{}"), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertViewsUnchangedAsync(h, before);
    }

    [Fact]
    public async Task Deleting_a_sort_removes_only_that_sort()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        await Task.Delay(50);

        var response = await DeleteAsync(h, "/views/vw111111/sorts/srt11111");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var after = await ReadAsync(response);
        Assert.True(UpdatedAt(after) > UpdatedAt(before));
        Assert.Equal(["raws1111", "srt33333"], ChildIds(View(after, "vw111111"), "sorts"));
        Assert.True(SameJson(Child(View(before, "vw111111"), "sorts", "raws1111"), Child(View(after, "vw111111"), "sorts", "raws1111")));

        await AssertErrorAsync(await DeleteAsync(h, "/views/vw111111/sorts/srt11111"), HttpStatusCode.NotFound, "unknown_sort");
        await AssertErrorAsync(await DeleteAsync(h, "/views/nope1234/sorts/srt33333"), HttpStatusCode.NotFound, "unknown_view");
    }

    [Fact]
    public async Task Every_route_answers_404_for_an_unknown_database()
    {
        await using var h = await SeedAsync();
        const string root = "/api/databases/nope/views";

        await AssertErrorAsync(await h.Client.PostAsync(root + "/vw111111/duplicate", Body("{}")), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await h.Client.DeleteAsync(root + "/vw111111"), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await h.Client.PostAsync(root + "/vw111111/filters", Body("""{"propertyId":"title","condition":"x"}""")), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await h.Client.PutAsync(root + "/vw111111/filters/flt11111", Body("""{"set":{"condition":"x"}}""")), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await h.Client.DeleteAsync(root + "/vw111111/filters/flt11111"), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await h.Client.PostAsync(root + "/vw111111/sorts", Body("""{"propertyId":"title","direction":"asc"}""")), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await h.Client.PutAsync(root + "/vw111111/sorts/srt11111", Body("""{"set":{"direction":"asc"}}""")), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await h.Client.PutAsync(root + "/vw111111/sorts/srt11111/position", Body("{}")), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await h.Client.DeleteAsync(root + "/vw111111/sorts/srt11111"), HttpStatusCode.NotFound, "unknown_database");
    }
}
