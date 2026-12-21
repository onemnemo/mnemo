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
/// The property and option routes over a real store: each route's success, 404s and refusal codes, raw
/// siblings and unknown keys surviving as parsed JSON, minted ids, the view list a new property joins, and
/// the Name property's protection.
/// </summary>
[Collection("Database id candidate source")]
public sealed class DatabaseSchemaEndpointTests
{
    private const string Properties =
        """
        [
          {"id":"title","name":"Name","type":"title","config":{}},
          {"id":"txt11111","name":"Notes","type":"text","config":{"format":"plain"},"zzz":{"keep":1}},
          {"id":"sel11111","name":"Pick","type":"select","config":{"decimals":2,"hold":"x","options":[
            {"id":"opt11111","name":"One","color":"red","future":true},
            {"id":"raw22222","name":5},
            {"id":"opt33333","name":"Three"}]},"zzz":{"keep":2}},
          {"id":"sta11111","name":"State","type":"status","config":{"options":[{"id":"sta1aaaa","name":"Start","group":"todo"}]}},
          {"id":"fut11111","name":"Future","type":"hologram","config":{"options":[{"id":"fut1aaaa","name":"x"}]}},
          {"id":"raw11111","name":5}
        ]
        """;

    private const string Views =
        """
        [
          {"id":"vw111111","name":"Table","layout":"table","order":"i","filters":[],"sorts":[],"group":null,"visible":["title","txt11111"],"widths":{},"openIn":"peek","ownerBlockId":null},
          {"id":"vw222222","name":"All","layout":"table","order":"j","filters":[],"sorts":[],"group":null,"widths":{},"openIn":"peek","ownerBlockId":null},
          {"id":"vw333333","name":7}
        ]
        """;

    private static readonly string[] RawIds = ["raw11111", "raw22222", "vw333333"];

    private static async Task<DatabaseHttpHarness> SeedAsync(string properties = Properties, string views = Views)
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
            DatabaseSchemaCodec.DecodeProperties(properties),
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

    private static Task<HttpResponseMessage> PostAsync(DatabaseHttpHarness h, string path, string json) =>
        h.Client.PostAsync("/api/databases/db-1" + path, Body(json));

    private static Task<HttpResponseMessage> PutAsync(DatabaseHttpHarness h, string path, string json) =>
        h.Client.PutAsync("/api/databases/db-1" + path, Body(json));

    private static async Task<JsonElement> GetAsync(DatabaseHttpHarness h) =>
        await ReadAsync(await h.Client.GetAsync("/api/databases/db-1"));

    private static JsonElement Prop(JsonElement database, string id) =>
        database.GetProperty("properties").EnumerateArray().First(p => p.GetProperty("id").GetString() == id);

    private static JsonElement View(JsonElement database, string id) =>
        database.GetProperty("views").EnumerateArray().First(p => p.GetProperty("id").GetString() == id);

    private static string[] PropertyIds(JsonElement database) =>
        [.. database.GetProperty("properties").EnumerateArray().Select(p => p.GetProperty("id").GetString()!)];

    private static string[] OptionIds(JsonElement property) =>
        [.. property.GetProperty("config").GetProperty("options").EnumerateArray().Select(o => o.GetProperty("id").GetString()!)];

    /// <summary>Compares two values as JSON. An answer's <c>previous</c> is not stored, so it is left out.</summary>
    private static bool SameJson(JsonElement a, JsonElement b) =>
        JsonNode.DeepEquals(WithoutPrevious(a), WithoutPrevious(b));

    private static JsonNode? WithoutPrevious(JsonElement element)
    {
        var node = JsonNode.Parse(element.GetRawText());
        if (node is JsonObject obj)
            obj.Remove("previous");
        return node;
    }

    private static void AssertSame(JsonElement before, JsonElement after, string propertyId) =>
        Assert.True(SameJson(Prop(before, propertyId), Prop(after, propertyId)), propertyId);

    private static DateTimeOffset UpdatedAt(JsonElement database) => database.GetProperty("updatedAt").GetDateTimeOffset();

    // ---- Adding a property -----------------------------------------------------------------------

    [Fact]
    public async Task Adding_a_property_appends_it_with_a_minted_id_and_stamps_the_edit()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        await Task.Delay(50);

        var response = await PostAsync(h, "/properties", """{"name":"Due","type":"date"}""");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var after = await ReadAsync(response);
        var added = after.GetProperty("properties").EnumerateArray().Last();
        Assert.Equal("Due", added.GetProperty("name").GetString());
        Assert.Equal("date", added.GetProperty("type").GetString());
        Assert.Equal(JsonValueKind.Object, added.GetProperty("config").ValueKind);
        var id = added.GetProperty("id").GetString()!;
        Assert.Equal(8, id.Length);
        Assert.DoesNotContain(id, PropertyIds(before));
        Assert.True(UpdatedAt(after) > UpdatedAt(before));
        Assert.Equal(PropertyIds(before).Length + 1, PropertyIds(after).Length);
        foreach (var existing in PropertyIds(before))
            AssertSame(before, after, existing);
        Assert.True(SameJson(await GetAsync(h), after));
    }

    [Fact]
    public async Task A_new_property_always_goes_last_and_into_only_the_named_view_after_the_named_property()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        var answered = await ReadAsync(await PostAsync(h, "/properties", """{"name":"Due","type":"date","afterPropertyId":"title","viewId":"vw111111"}"""));

        var after = await GetAsync(h);
        Assert.True(SameJson(answered, after));
        var ids = PropertyIds(after);
        var added = ids[^1];
        Assert.Equal(PropertyIds(before), ids[..^1]);
        Assert.Equal(["title", added, "txt11111"], View(after, "vw111111").GetProperty("visible").EnumerateArray().Select(v => v.GetString()));
        Assert.Equal(["title", "txt11111", "sel11111", "sta11111", "fut11111"], View(after, "vw222222").GetProperty("visible").EnumerateArray().Select(v => v.GetString()));
        Assert.True(SameJson(View(before, "vw333333"), View(after, "vw333333")));
    }

    [Fact]
    public async Task Other_views_without_a_visible_list_get_one_that_leaves_the_new_property_out_in_one_write()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await ReadAsync(await PostAsync(h, "/properties", """{"name":"Due","type":"date","viewId":"vw111111"}"""));

        var after = await GetAsync(h);
        var added = PropertyIds(after)[^1];
        var other = View(after, "vw222222");
        Assert.DoesNotContain(added, other.GetProperty("visible").EnumerateArray().Select(v => v.GetString()));
        Assert.Equal(["title", "txt11111", "sel11111", "sta11111", "fut11111"], other.GetProperty("visible").EnumerateArray().Select(v => v.GetString()));
        Assert.Equal(before.GetProperty("views")[1].GetProperty("widths").GetRawText(), other.GetProperty("widths").GetRawText());
        Assert.Equal(["title", "txt11111", added], View(after, "vw111111").GetProperty("visible").EnumerateArray().Select(v => v.GetString()));
    }

    [Fact]
    public async Task A_deleted_property_stays_out_of_the_list_written_to_other_views_and_the_title_comes_first()
    {
        const string props = """[{"id":"txt11111","name":"A","type":"text","config":{}},{"id":"title","name":"Name","type":"title","config":{}},{"id":"del11111","name":"D","type":"text","config":{},"deleted":true},{"id":"raw11111","name":5}]""";
        const string views = """[{"id":"vw111111","name":"T","layout":"table","order":"i"},{"id":"vw222222","name":"U","layout":"table","order":"j","visible":["txt11111"]},{"id":"vw444444","name":"V","layout":"table","order":"k"}]""";
        await using var h = await SeedAsync(props, views);

        await ReadAsync(await PostAsync(h, "/properties", """{"name":"Due","type":"date","viewId":"vw111111"}"""));

        var after = await GetAsync(h);
        Assert.Equal(["title", "txt11111"], View(after, "vw444444").GetProperty("visible").EnumerateArray().Select(v => v.GetString()));
        Assert.Equal(["txt11111"], View(after, "vw222222").GetProperty("visible").EnumerateArray().Select(v => v.GetString()));
        Assert.False(View(after, "vw111111").TryGetProperty("visible", out _));
    }

    [Fact]
    public async Task Adding_a_property_without_a_view_leaves_every_view_alone()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await ReadAsync(await PostAsync(h, "/properties", """{"name":"Due","type":"date"}"""));

        Assert.True(SameJson(before.GetProperty("views"), (await GetAsync(h)).GetProperty("views")));
    }

    [Fact]
    public async Task At_start_puts_the_property_before_the_first_column_of_the_view_with_a_visible_list()
    {
        await using var h = await SeedAsync();

        await ReadAsync(await PostAsync(h, "/properties", """{"name":"Due","type":"date","viewId":"vw111111","atStart":true}"""));

        var after = await GetAsync(h);
        var added = PropertyIds(after)[^1];
        Assert.Equal([added, "title", "txt11111"], View(after, "vw111111").GetProperty("visible").EnumerateArray().Select(v => v.GetString()));
        Assert.DoesNotContain(added, View(after, "vw222222").GetProperty("visible").EnumerateArray().Select(v => v.GetString()));
    }

    [Fact]
    public async Task At_start_in_a_view_with_no_visible_list_writes_one_with_the_new_property_first()
    {
        await using var h = await SeedAsync();

        await ReadAsync(await PostAsync(h, "/properties", """{"name":"Due","type":"date","viewId":"vw222222","atStart":true}"""));

        var after = await GetAsync(h);
        var added = PropertyIds(after)[^1];
        Assert.Equal([added, "title", "txt11111", "sel11111", "sta11111", "fut11111"], View(after, "vw222222").GetProperty("visible").EnumerateArray().Select(v => v.GetString()));
        Assert.Equal(["title", "txt11111"], View(after, "vw111111").GetProperty("visible").EnumerateArray().Select(v => v.GetString()));
    }

    [Fact]
    public async Task After_a_property_in_a_view_with_no_visible_list_writes_one_with_the_new_property_there()
    {
        await using var h = await SeedAsync();

        await ReadAsync(await PostAsync(h, "/properties", """{"name":"Due","type":"date","viewId":"vw222222","afterPropertyId":"txt11111"}"""));

        var after = await GetAsync(h);
        var added = PropertyIds(after)[^1];
        Assert.Equal(["title", "txt11111", added, "sel11111", "sta11111", "fut11111"], View(after, "vw222222").GetProperty("visible").EnumerateArray().Select(v => v.GetString()));
    }

    [Theory]
    [InlineData("""{"name":"X","type":"text","viewId":"vw111111","atStart":true,"afterPropertyId":"title"}""")]
    [InlineData("""{"name":"X","type":"text","atStart":true}""")]
    public async Task At_start_is_refused_with_an_after_id_or_without_a_view_and_changes_nothing(string json)
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PostAsync(h, "/properties", json), HttpStatusCode.BadRequest, "invalid_request");

        Assert.True(SameJson(before, await GetAsync(h)));
    }

    [Fact]
    public async Task A_view_with_no_visible_list_is_left_alone_and_shows_the_new_property_last()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await ReadAsync(await PostAsync(h, "/properties", """{"name":"A","type":"text","viewId":"vw222222"}"""));

        var after = await GetAsync(h);
        Assert.True(SameJson(View(before, "vw222222"), View(after, "vw222222")));
        Assert.False(View(after, "vw222222").TryGetProperty("visible", out _));
        Assert.Equal("A", Prop(after, PropertyIds(after)[^1]).GetProperty("name").GetString());
        Assert.Equal(PropertyIds(before), PropertyIds(after)[..^1]);
    }

    [Theory]
    [InlineData("sel11111")]
    [InlineData("raw11111")]
    [InlineData("ghost")]
    public async Task An_after_id_missing_from_the_visible_list_puts_the_new_property_last_in_it(string afterId)
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        var response = await PostAsync(h, "/properties", "{\"name\":\"B\",\"type\":\"text\",\"viewId\":\"vw111111\",\"afterPropertyId\":\"" + afterId + "\"}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var after = await GetAsync(h);
        var ids = PropertyIds(after);
        Assert.Equal(PropertyIds(before), ids[..^1]);
        Assert.Equal(["title", "txt11111", ids[^1]], View(after, "vw111111").GetProperty("visible").EnumerateArray().Select(v => v.GetString()));
    }

    [Fact]
    public async Task Adding_a_property_with_options_mints_distinct_ids()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await ReadAsync(await PostAsync(h, "/properties",
            """{"name":"Stage","type":"status","options":[{"name":"A","group":"todo"},{"name":"B","group":"doing","color":"blue"},{"name":"C","group":"done"}]}"""));

        var after = await GetAsync(h);
        var added = after.GetProperty("properties").EnumerateArray().Last();
        var options = OptionIds(added);
        Assert.Equal(3, options.Length);
        var all = PropertyIds(after).Concat(options).Concat(
            after.GetProperty("properties").EnumerateArray().Where(p => p.TryGetProperty("config", out var c) && c.TryGetProperty("options", out _) && p.GetProperty("id").GetString() != added.GetProperty("id").GetString())
                .SelectMany(OptionIds)).ToList();
        Assert.Equal(all.Count, all.Distinct().Count());
        Assert.Equal("blue", added.GetProperty("config").GetProperty("options")[1].GetProperty("color").GetString());
        Assert.Equal("doing", added.GetProperty("config").GetProperty("options")[1].GetProperty("group").GetString());
        AssertSame(before, after, "sel11111");
    }

    [Fact]
    public async Task A_new_property_and_its_options_skip_every_id_in_use()
    {
        await using var h = await SeedAsync();

        using (Candidates("raw11111", "raw22222", "vw333333", "vw111111", "title", "txt11111", "opt11111", "newprop1", "raw11111", "sta1aaaa", "newopt01", "newopt02"))
        {
            var response = await PostAsync(h, "/properties", """{"name":"Stage","type":"status","options":[{"name":"A","group":"todo"},{"name":"B","group":"done"}]}""");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        }

        var added = Prop(await GetAsync(h), "newprop1");
        Assert.Equal(["newopt01", "newopt02"], OptionIds(added));
    }

    [Fact]
    public async Task A_select_property_without_options_starts_with_an_empty_option_list()
    {
        await using var h = await SeedAsync();

        var after = await ReadAsync(await PostAsync(h, "/properties", """{"name":"Tag","type":"multi"}"""));

        Assert.Empty(OptionIds(after.GetProperty("properties").EnumerateArray().Last()));
    }

    [Theory]
    [InlineData("""{"name":"X","type":"title"}""", "database_property_type")]
    [InlineData("""{"name":"X","type":"hologram"}""", "database_property_type")]
    [InlineData("""{"name":"X","type":"text","options":[{"name":"A"}]}""", "database_property_type")]
    [InlineData("""{"type":"text"}""", "invalid_request")]
    [InlineData("""{"name":"X"}""", "invalid_request")]
    [InlineData("""{"name":"X","type":"status","options":[{"name":"A"}]}""", "invalid_request")]
    [InlineData("""{"name":"X","type":"select","options":[{"name":"A","group":"todo"}]}""", "invalid_request")]
    [InlineData("""{"name":"X","type":"status","options":[{"name":"A","group":"later"}]}""", "invalid_request")]
    public async Task Adding_a_property_refuses_a_bad_body_and_changes_nothing(string json, string code)
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PostAsync(h, "/properties", json), HttpStatusCode.BadRequest, code);

        Assert.True(SameJson(before, await GetAsync(h)));
    }

    [Fact]
    public async Task Adding_a_property_refuses_a_missing_database_and_view()
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(await h.Client.PostAsync("/api/databases/nope/properties", Body("""{"name":"X","type":"text"}""")), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await PostAsync(h, "/properties", """{"name":"X","type":"text","viewId":"ghost"}"""), HttpStatusCode.NotFound, "unknown_view");
        await AssertErrorAsync(await PostAsync(h, "/properties", """{"name":"X","type":"text","viewId":"vw333333"}"""), HttpStatusCode.BadRequest, "database_element_readonly");
    }

    // ---- Changing a property ---------------------------------------------------------------------

    [Fact]
    public async Task Renaming_a_property_keeps_its_unknown_keys_and_its_siblings_and_stamps_the_edit()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        await Task.Delay(50);

        var response = await PutAsync(h, "/properties/sel11111", """{"set":{"name":"Choice"}}""");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var after = await GetAsync(h);
        Assert.True(SameJson(await ReadAsync(response), after));
        var edited = Prop(after, "sel11111");
        Assert.Equal("Choice", edited.GetProperty("name").GetString());
        Assert.Equal(2, edited.GetProperty("zzz").GetProperty("keep").GetInt32());
        Assert.Equal("x", edited.GetProperty("config").GetProperty("hold").GetString());
        Assert.True(SameJson(Prop(before, "sel11111").GetProperty("config"), edited.GetProperty("config")));
        Assert.True(UpdatedAt(after) > UpdatedAt(before));
        Assert.Equal(PropertyIds(before), PropertyIds(after));
        foreach (var other in PropertyIds(before).Where(p => p != "sel11111"))
            AssertSame(before, after, other);
        Assert.True(SameJson(before.GetProperty("views"), after.GetProperty("views")));
    }

    [Fact]
    public async Task A_type_change_keeps_every_config_key()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        var after = await ReadAsync(await PutAsync(h, "/properties/sel11111", """{"set":{"type":"text"}}"""));

        var edited = Prop(after, "sel11111");
        Assert.Equal("text", edited.GetProperty("type").GetString());
        Assert.True(SameJson(Prop(before, "sel11111").GetProperty("config"), edited.GetProperty("config")));
        Assert.True(SameJson(Prop(before, "sel11111").GetProperty("zzz"), edited.GetProperty("zzz")));
    }

    [Fact]
    public async Task A_type_change_can_bring_new_options_in_one_write()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        var after = await ReadAsync(await PutAsync(h, "/properties/txt11111", """{"set":{"type":"select","options":[{"name":"A"},{"name":"B","color":"green"}]}}"""));

        var edited = Prop(after, "txt11111");
        Assert.Equal("select", edited.GetProperty("type").GetString());
        Assert.Equal("plain", edited.GetProperty("config").GetProperty("format").GetString());
        Assert.Equal(2, OptionIds(edited).Length);
        Assert.Equal(2, OptionIds(edited).Distinct().Count());
        Assert.Equal(1, edited.GetProperty("zzz").GetProperty("keep").GetInt32());

        var appended = await ReadAsync(await PutAsync(h, "/properties/sel11111", """{"set":{"options":[{"name":"Four"}]}}"""));
        var options = OptionIds(Prop(appended, "sel11111"));
        Assert.Equal(["opt11111", "raw22222", "opt33333"], options.Take(3));
        Assert.Equal(4, options.Length);
        Assert.DoesNotContain(options[3], OptionIds(Prop(before, "sel11111")));
        Assert.True(SameJson(Prop(before, "sel11111").GetProperty("config").GetProperty("options")[1], Prop(appended, "sel11111").GetProperty("config").GetProperty("options")[1]));
    }

    [Fact]
    public async Task Options_come_only_with_a_select_multi_or_status_type()
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(await PutAsync(h, "/properties/txt11111", """{"set":{"options":[{"name":"A"}]}}"""), HttpStatusCode.BadRequest, "database_property_type");
        await AssertErrorAsync(await PutAsync(h, "/properties/txt11111", """{"set":{"type":"date","options":[{"name":"A"}]}}"""), HttpStatusCode.BadRequest, "database_property_type");
        await AssertErrorAsync(await PutAsync(h, "/properties/sta11111", """{"set":{"options":[{"name":"A"}]}}"""), HttpStatusCode.BadRequest, "invalid_request");
    }

    [Fact]
    public async Task A_property_can_be_deleted_and_restored_and_its_options_stay()
    {
        await using var h = await SeedAsync();

        var deleted = await ReadAsync(await PutAsync(h, "/properties/sel11111", """{"set":{"deleted":true}}"""));
        Assert.True(Prop(deleted, "sel11111").GetProperty("deleted").GetBoolean());
        Assert.Equal(3, OptionIds(Prop(deleted, "sel11111")).Length);

        var restored = await ReadAsync(await PutAsync(h, "/properties/sel11111", """{"set":{"deleted":false,"name":"Back"}}"""));
        Assert.False(Prop(restored, "sel11111").GetProperty("deleted").GetBoolean());
        Assert.Equal("Back", Prop(restored, "sel11111").GetProperty("name").GetString());
    }

    [Fact]
    public async Task The_name_property_can_be_renamed_and_nothing_else()
    {
        await using var h = await SeedAsync();

        var renamed = await ReadAsync(await PutAsync(h, "/properties/title", """{"set":{"name":"Task"}}"""));
        Assert.Equal("Task", Prop(renamed, "title").GetProperty("name").GetString());
        Assert.Equal("title", Prop(renamed, "title").GetProperty("type").GetString());

        await AssertErrorAsync(await PutAsync(h, "/properties/title", """{"set":{"type":"text"}}"""), HttpStatusCode.BadRequest, "database_property_reserved");
        await AssertErrorAsync(await PutAsync(h, "/properties/title", """{"set":{"deleted":true}}"""), HttpStatusCode.BadRequest, "database_property_reserved");
        await AssertErrorAsync(await PutAsync(h, "/properties/txt11111", """{"set":{"type":"title"}}"""), HttpStatusCode.BadRequest, "database_property_type");
        await AssertErrorAsync(await PutAsync(h, "/properties/title", """{"set":{"type":"title"}}"""), HttpStatusCode.BadRequest, "database_property_type");
        Assert.Equal("Task", Prop(await GetAsync(h), "title").GetProperty("name").GetString());
    }

    [Fact]
    public async Task A_property_of_an_unknown_type_can_be_renamed_and_deleted_but_not_retyped_or_given_options()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        var edited = await ReadAsync(await PutAsync(h, "/properties/fut11111", """{"set":{"name":"Later","deleted":true}}"""));
        var future = Prop(edited, "fut11111");
        Assert.Equal("Later", future.GetProperty("name").GetString());
        Assert.True(future.GetProperty("deleted").GetBoolean());
        Assert.Equal("hologram", future.GetProperty("type").GetString());
        Assert.True(SameJson(Prop(before, "fut11111").GetProperty("config"), future.GetProperty("config")));

        await AssertErrorAsync(await PutAsync(h, "/properties/fut11111", """{"set":{"type":"text"}}"""), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertErrorAsync(await PutAsync(h, "/properties/fut11111", """{"set":{"options":[{"name":"A"}]}}"""), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertErrorAsync(await PostAsync(h, "/properties/fut11111/options", """{"name":"A"}"""), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertErrorAsync(await PutAsync(h, "/properties/fut11111/options/fut1aaaa", """{"set":{"name":"B"}}"""), HttpStatusCode.BadRequest, "database_element_readonly");
    }

    [Fact]
    public async Task A_raw_property_is_refused_and_every_raw_sibling_stays_as_stored()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PutAsync(h, "/properties/raw11111", """{"set":{"name":"X"}}"""), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertErrorAsync(await PostAsync(h, "/properties/raw11111/options", """{"name":"X"}"""), HttpStatusCode.BadRequest, "database_element_readonly");

        Assert.Equal(HttpStatusCode.OK, (await PutAsync(h, "/properties/txt11111", """{"set":{"name":"Memo"}}""")).StatusCode);
        var after = await GetAsync(h);
        AssertSame(before, after, "raw11111");
        Assert.True(SameJson(before.GetProperty("views")[2], after.GetProperty("views")[2]));
    }

    [Fact]
    public async Task Editing_a_property_refuses_a_missing_target_and_a_bad_body()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await h.Client.PutAsync("/api/databases/nope/properties/txt11111", Body("""{"set":{"name":"X"}}""")), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await PutAsync(h, "/properties/ghost", """{"set":{"name":"X"}}"""), HttpStatusCode.NotFound, "unknown_property");
        await AssertErrorAsync(await PutAsync(h, "/properties/txt11111", """{"set":{"color":"red"}}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/properties/txt11111", """{"set":{"name":null}}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/properties/txt11111", """{"set":{"name":5}}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/properties/txt11111", """{"clear":["name"]}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/properties/txt11111", "{\"set\":{\"name\":\"" + new string('x', 201) + "\"}}"), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/properties/txt11111", """{"set":{"type":"hologram"}}"""), HttpStatusCode.BadRequest, "database_property_type");

        Assert.True(SameJson(before, await GetAsync(h)));
    }

    [Fact]
    public async Task An_empty_edit_returns_the_database_without_stamping_it()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        var after = await ReadAsync(await PutAsync(h, "/properties/txt11111", "{}"));

        Assert.Equal(UpdatedAt(before), UpdatedAt(after));
        Assert.True(SameJson(before, after));
    }

    // ---- Adding an option ------------------------------------------------------------------------

    [Fact]
    public async Task Adding_an_option_appends_it_and_leaves_the_other_options_as_stored()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        await Task.Delay(50);

        var response = await PostAsync(h, "/properties/sel11111/options", """{"name":"Four","color":"teal"}""");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var after = await GetAsync(h);
        Assert.True(SameJson(await ReadAsync(response), after));
        var options = Prop(after, "sel11111").GetProperty("config").GetProperty("options");
        Assert.Equal(4, options.GetArrayLength());
        Assert.Equal("Four", options[3].GetProperty("name").GetString());
        Assert.Equal("teal", options[3].GetProperty("color").GetString());
        Assert.DoesNotContain(options[3].GetProperty("id").GetString()!, RawIds);
        var beforeOptions = Prop(before, "sel11111").GetProperty("config").GetProperty("options");
        for (var i = 0; i < 3; i++)
            Assert.True(SameJson(beforeOptions[i], options[i]), $"option {i}");
        Assert.Equal(2, Prop(after, "sel11111").GetProperty("zzz").GetProperty("keep").GetInt32());
        Assert.True(UpdatedAt(after) > UpdatedAt(before));
    }

    [Fact]
    public async Task An_option_goes_after_the_named_option_and_a_status_option_needs_a_group()
    {
        await using var h = await SeedAsync();

        var after = await ReadAsync(await PostAsync(h, "/properties/sel11111/options", """{"name":"Two","afterOptionId":"raw22222"}"""));
        var ids = OptionIds(Prop(after, "sel11111"));
        Assert.Equal(["opt11111", "raw22222"], ids.Take(2));
        Assert.Equal("opt33333", ids[3]);

        var status = await ReadAsync(await PostAsync(h, "/properties/sta11111/options", """{"name":"Go","group":"doing"}"""));
        Assert.Equal("doing", Prop(status, "sta11111").GetProperty("config").GetProperty("options")[1].GetProperty("group").GetString());

        await AssertErrorAsync(await PostAsync(h, "/properties/sta11111/options", """{"name":"Go"}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PostAsync(h, "/properties/sel11111/options", """{"name":"Go","group":"todo"}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PostAsync(h, "/properties/sta11111/options", """{"name":"Go","group":"later"}"""), HttpStatusCode.BadRequest, "invalid_request");
    }

    [Fact]
    public async Task Adding_an_option_refuses_a_missing_target_a_wrong_type_and_a_bad_body()
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(await h.Client.PostAsync("/api/databases/nope/properties/sel11111/options", Body("""{"name":"A"}""")), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await PostAsync(h, "/properties/ghost/options", """{"name":"A"}"""), HttpStatusCode.NotFound, "unknown_property");
        await AssertErrorAsync(await PostAsync(h, "/properties/sel11111/options", """{"name":"A","afterOptionId":"ghost"}"""), HttpStatusCode.NotFound, "unknown_option");
        await AssertErrorAsync(await PostAsync(h, "/properties/txt11111/options", """{"name":"A"}"""), HttpStatusCode.BadRequest, "database_property_type");
        await AssertErrorAsync(await PostAsync(h, "/properties/sel11111/options", """{"color":"red"}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PostAsync(h, "/properties/sel11111/options", "{\"name\":\"A\",\"color\":\"" + new string('c', 33) + "\"}"), HttpStatusCode.BadRequest, "invalid_request");
    }

    [Fact]
    public async Task Minted_option_ids_are_distinct_across_writes()
    {
        await using var h = await SeedAsync();
        for (var i = 0; i < 25; i++)
            Assert.Equal(HttpStatusCode.OK, (await PostAsync(h, "/properties/sel11111/options", "{\"name\":\"n" + i + "\"}")).StatusCode);
        var database = await GetAsync(h);

        var ids = OptionIds(Prop(database, "sel11111"));
        Assert.Equal(28, ids.Length);
        Assert.Equal(28, ids.Distinct().Count());
    }

    [Fact]
    public async Task A_new_option_skips_every_id_in_use()
    {
        await using var h = await SeedAsync();

        using (Candidates("raw22222", "opt11111", "raw11111", "vw333333", "vw111111", "title", "sta1aaaa", "newopt01"))
            Assert.Equal(HttpStatusCode.OK, (await PostAsync(h, "/properties/sel11111/options", """{"name":"Four"}""")).StatusCode);

        var options = Prop(await GetAsync(h), "sel11111").GetProperty("config").GetProperty("options");
        Assert.Equal("newopt01", options[3].GetProperty("id").GetString());
        Assert.Equal("Four", options[3].GetProperty("name").GetString());
    }

    [Fact]
    public async Task Option_routes_keep_the_config_keys_and_every_raw_sibling_in_storage()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        Assert.Equal(HttpStatusCode.OK, (await PostAsync(h, "/properties/sel11111/options", """{"name":"Four"}""")).StatusCode);
        AssertSiblingsKept(before, await GetAsync(h));
        Assert.Equal(HttpStatusCode.OK, (await PutAsync(h, "/properties/sel11111/options/opt33333", """{"set":{"name":"Drei"}}""")).StatusCode);
        AssertSiblingsKept(before, await GetAsync(h));
        Assert.Equal(HttpStatusCode.OK, (await PutAsync(h, "/properties/sel11111/options/opt33333/position", "{}")).StatusCode);
        var stored = await GetAsync(h);
        AssertSiblingsKept(before, stored);
        Assert.Equal("Drei", Prop(stored, "sel11111").GetProperty("config").GetProperty("options")[0].GetProperty("name").GetString());
    }

    private static void AssertSiblingsKept(JsonElement before, JsonElement stored)
    {
        var beforeSelect = Prop(before, "sel11111");
        var storedSelect = Prop(stored, "sel11111");
        Assert.Equal(2, storedSelect.GetProperty("zzz").GetProperty("keep").GetInt32());
        Assert.Equal("x", storedSelect.GetProperty("config").GetProperty("hold").GetString());
        Assert.Equal(2, storedSelect.GetProperty("config").GetProperty("decimals").GetInt32());
        var beforeOptions = beforeSelect.GetProperty("config").GetProperty("options");
        var storedOptions = storedSelect.GetProperty("config").GetProperty("options").EnumerateArray().ToList();
        Assert.Contains(storedOptions, o => SameJson(o, beforeOptions[1]));
        Assert.Contains(storedOptions, o => o.GetProperty("id").GetString() == "opt11111" && o.GetProperty("future").GetBoolean());
        AssertSame(before, stored, "raw11111");
        AssertSame(before, stored, "txt11111");
        AssertSame(before, stored, "fut11111");
        Assert.True(SameJson(before.GetProperty("views"), stored.GetProperty("views")));
    }

    // ---- Changing an option ----------------------------------------------------------------------

    [Fact]
    public async Task Changing_an_option_keeps_its_unknown_keys_and_its_siblings_and_stamps_the_edit()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        await Task.Delay(50);

        var response = await PutAsync(h, "/properties/sel11111/options/opt11111", """{"set":{"name":"Uno","deleted":true},"clear":["color"]}""");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var after = await GetAsync(h);
        Assert.True(SameJson(await ReadAsync(response), after));
        var options = Prop(after, "sel11111").GetProperty("config").GetProperty("options");
        Assert.Equal("Uno", options[0].GetProperty("name").GetString());
        Assert.True(options[0].GetProperty("deleted").GetBoolean());
        Assert.False(options[0].TryGetProperty("color", out _));
        Assert.True(options[0].GetProperty("future").GetBoolean());
        var beforeOptions = Prop(before, "sel11111").GetProperty("config").GetProperty("options");
        Assert.True(SameJson(beforeOptions[1], options[1]));
        Assert.True(SameJson(beforeOptions[2], options[2]));
        Assert.True(UpdatedAt(after) > UpdatedAt(before));
    }

    [Fact]
    public async Task A_key_set_and_cleared_together_ends_up_set()
    {
        await using var h = await SeedAsync();

        var after = await ReadAsync(await PutAsync(h, "/properties/sel11111/options/opt11111", """{"set":{"color":"blue"},"clear":["color"]}"""));

        Assert.Equal("blue", Prop(after, "sel11111").GetProperty("config").GetProperty("options")[0].GetProperty("color").GetString());
    }

    [Fact]
    public async Task A_status_option_can_change_group_and_another_type_cannot()
    {
        await using var h = await SeedAsync();

        var after = await ReadAsync(await PutAsync(h, "/properties/sta11111/options/sta1aaaa", """{"set":{"group":"done"}}"""));
        Assert.Equal("done", Prop(after, "sta11111").GetProperty("config").GetProperty("options")[0].GetProperty("group").GetString());

        await AssertErrorAsync(await PutAsync(h, "/properties/sel11111/options/opt11111", """{"set":{"group":"done"}}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/properties/sta11111/options/sta1aaaa", """{"set":{"group":"later"}}"""), HttpStatusCode.BadRequest, "invalid_request");
    }

    [Fact]
    public async Task Changing_an_option_refuses_a_raw_or_missing_target_and_a_bad_body()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PutAsync(h, "/properties/sel11111/options/raw22222", """{"set":{"name":"X"}}"""), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertErrorAsync(await h.Client.PutAsync("/api/databases/nope/properties/sel11111/options/opt11111", Body("""{"set":{"name":"X"}}""")), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await PutAsync(h, "/properties/ghost/options/opt11111", """{"set":{"name":"X"}}"""), HttpStatusCode.NotFound, "unknown_property");
        await AssertErrorAsync(await PutAsync(h, "/properties/sel11111/options/ghost", """{"set":{"name":"X"}}"""), HttpStatusCode.NotFound, "unknown_option");
        await AssertErrorAsync(await PutAsync(h, "/properties/txt11111/options/opt11111", """{"set":{"name":"X"}}"""), HttpStatusCode.BadRequest, "database_property_type");
        await AssertErrorAsync(await PutAsync(h, "/properties/sel11111/options/opt11111", """{"set":{"id":"x"}}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/properties/sel11111/options/opt11111", """{"set":{"color":null}}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await PutAsync(h, "/properties/sel11111/options/opt11111", """{"clear":["name"]}"""), HttpStatusCode.BadRequest, "invalid_request");

        Assert.True(SameJson(before, await GetAsync(h)));
    }

    // ---- Moving an option ------------------------------------------------------------------------

    [Fact]
    public async Task Moving_an_option_reorders_the_array_and_leaves_raw_options_in_the_list()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        await Task.Delay(50);

        var toStart = await ReadAsync(await PutAsync(h, "/properties/sel11111/options/opt33333/position", "{}"));
        Assert.Equal(["opt33333", "opt11111", "raw22222"], OptionIds(Prop(toStart, "sel11111")));
        Assert.True(UpdatedAt(toStart) > UpdatedAt(before));

        var afterRaw = await ReadAsync(await PutAsync(h, "/properties/sel11111/options/opt33333/position", """{"afterOptionId":"raw22222"}"""));
        Assert.Equal(["opt11111", "raw22222", "opt33333"], OptionIds(Prop(afterRaw, "sel11111")));

        var answered = await ReadAsync(await PutAsync(h, "/properties/sel11111/options/opt11111/position", """{"afterOptionId":"opt33333"}"""));
        var first = await GetAsync(h);
        Assert.True(SameJson(answered, first));
        Assert.Equal(["raw22222", "opt33333", "opt11111"], OptionIds(Prop(first, "sel11111")));
        Assert.True(SameJson(
            Prop(before, "sel11111").GetProperty("config").GetProperty("options")[1],
            Prop(first, "sel11111").GetProperty("config").GetProperty("options")[0]));
        Assert.Equal(2, Prop(first, "sel11111").GetProperty("zzz").GetProperty("keep").GetInt32());
    }

    [Fact]
    public async Task Moving_an_option_refuses_a_raw_missing_or_self_target()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await PutAsync(h, "/properties/sel11111/options/raw22222/position", "{}"), HttpStatusCode.BadRequest, "database_element_readonly");
        await AssertErrorAsync(await PutAsync(h, "/properties/sel11111/options/ghost/position", "{}"), HttpStatusCode.NotFound, "unknown_option");
        await AssertErrorAsync(await PutAsync(h, "/properties/sel11111/options/opt11111/position", """{"afterOptionId":"ghost"}"""), HttpStatusCode.NotFound, "unknown_option");
        await AssertErrorAsync(await PutAsync(h, "/properties/sel11111/options/opt11111/position", """{"afterOptionId":"opt11111"}"""), HttpStatusCode.BadRequest, "invalid_request");
        await AssertErrorAsync(await h.Client.PutAsync("/api/databases/nope/properties/sel11111/options/opt11111/position", Body("{}")), HttpStatusCode.NotFound, "unknown_database");
        await AssertErrorAsync(await PutAsync(h, "/properties/ghost/options/opt11111/position", "{}"), HttpStatusCode.NotFound, "unknown_property");

        Assert.True(SameJson(before, await GetAsync(h)));
    }

    // ---- A held host -----------------------------------------------------------------------------

    [Fact]
    public async Task A_database_whose_host_note_is_held_can_still_be_edited()
    {
        await using var h = await SeedAsync();
        await h.Store.CaptureNoteAsync("host", "entry-1");

        var response = await PostAsync(h, "/properties", """{"name":"Due","type":"date"}""");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await ReadAsync(response);
        Assert.False(body.GetProperty("isLive").GetBoolean());
        Assert.Equal(HttpStatusCode.OK, (await PutAsync(h, "/properties/txt11111", """{"set":{"name":"Memo"}}""")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await PostAsync(h, "/properties/sel11111/options", """{"name":"Five"}""")).StatusCode);
    }
}
