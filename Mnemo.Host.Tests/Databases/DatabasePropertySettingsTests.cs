using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Databases.Model;
using Xunit;

namespace Mnemo.Host.Tests.Databases;

/// <summary>
/// The property settings (<c>format</c>, <c>decimals</c>, <c>hour12</c>, <c>default</c>) on the edit route,
/// the status starting option on row create, and the text values a change to select, multi or status keeps
/// as options.
/// </summary>
[Collection("Database id candidate source")]
public sealed class DatabasePropertySettingsTests
{
    private const string Properties =
        """
        [
          {"id":"title","name":"Name","type":"title","config":{}},
          {"id":"num11111","name":"Amount","type":"number","config":{}},
          {"id":"dat11111","name":"Due","type":"date","config":{}},
          {"id":"txt11111","name":"Notes","type":"text","config":{}},
          {"id":"sta11111","name":"State","type":"status","config":{"options":[
            {"id":"opt1done","name":"Done","group":"done"},
            {"id":"opt2todo","name":"Later","group":"todo","deleted":true},
            {"id":"opt3todo","name":"Start","group":"todo"},
            {"id":"opt4todo","name":"Next","group":"todo"},
            {"id":"opt5doin","name":"Going","group":"doing"}]}},
          {"id":"sel11111","name":"Pick","type":"select","config":{"options":[
            {"id":"sel1aaaa","name":"Red"},
            {"id":"sel2bbbb","name":"Blue","deleted":true},
            {"id":"sel3cccc","name":"Green"}]}}
        ]
        """;

    private const string Views =
        """[{"id":"vw111111","name":"Table","layout":"table","order":"i","filters":[],"sorts":[],"group":null,"widths":{},"openIn":"peek","ownerBlockId":null}]""";

    private static async Task<DatabaseHttpHarness> SeedAsync(string properties = Properties, params (string Id, Dictionary<string, CellValue>? Cells)[] rows)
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
            DatabaseSchemaCodec.DecodeViews(Views),
            default,
            default);
        var made = rows.Length == 0 ? new[] { ("r0", (Dictionary<string, CellValue>?)null) } : rows;
        var created = await h.Databases.CreateAsync(record, host, [.. made.Select(r => new NewRow(new Note { NoteId = r.Item1, Title = string.Empty }, r.Item2))]);
        Assert.True(created.IsSuccess, created.ErrorMessage);
        return h;
    }

    private static Dictionary<string, CellValue> Cells(string propertyId, CellValue cell) => new() { [propertyId] = cell };

    private static StringContent Body(string json) => new(json, Encoding.UTF8, "application/json");

    private static async Task<JsonElement> ReadAsync(HttpResponseMessage response)
    {
        using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return document.RootElement.Clone();
    }

    private static Task<HttpResponseMessage> EditAsync(DatabaseHttpHarness h, string propertyId, string json) =>
        h.Client.PutAsync($"/api/databases/db-1/properties/{propertyId}", Body(json));

    private static async Task<JsonElement> GetAsync(DatabaseHttpHarness h) =>
        await ReadAsync(await h.Client.GetAsync("/api/databases/db-1"));

    private static JsonElement Prop(JsonElement database, string id) =>
        database.GetProperty("properties").EnumerateArray().First(p => p.GetProperty("id").GetString() == id);

    private static bool SameJson(JsonElement a, JsonElement b) =>
        JsonNode.DeepEquals(JsonNode.Parse(a.GetRawText()), JsonNode.Parse(b.GetRawText()));

    private static async Task AssertRefusedAsync(DatabaseHttpHarness h, string propertyId, string json, string code)
    {
        var before = await GetAsync(h);
        var response = await EditAsync(h, propertyId, json);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(code, (await ReadAsync(response)).GetProperty("error").GetString());
        Assert.True(SameJson(before, await GetAsync(h)), json);
    }

    private static JsonElement Config(JsonElement database, string id) => Prop(database, id).GetProperty("config");

    // ---- Settings ----------------------------------------------------------------------------------

    [Fact]
    public async Task Number_settings_are_set_then_cleared()
    {
        await using var h = await SeedAsync();

        var set = await ReadAsync(await EditAsync(h, "num11111", """{"set":{"format":"percent","decimals":3}}"""));
        Assert.Equal("percent", Config(set, "num11111").GetProperty("format").GetString());
        Assert.Equal(3, Config(set, "num11111").GetProperty("decimals").GetInt32());

        var zero = await ReadAsync(await EditAsync(h, "num11111", """{"set":{"decimals":0,"format":"separators"}}"""));
        Assert.Equal(0, Config(zero, "num11111").GetProperty("decimals").GetInt32());
        Assert.Equal("separators", Config(zero, "num11111").GetProperty("format").GetString());

        var cleared = await ReadAsync(await EditAsync(h, "num11111", """{"clear":["format","decimals"]}"""));
        Assert.False(Config(cleared, "num11111").TryGetProperty("format", out _));
        Assert.False(Config(cleared, "num11111").TryGetProperty("decimals", out _));
    }

    [Theory]
    [InlineData("plain")]
    [InlineData("separators")]
    [InlineData("percent")]
    public async Task Every_number_format_is_stored_as_given(string format)
    {
        await using var h = await SeedAsync();
        var after = await ReadAsync(await EditAsync(h, "num11111", $$$"""{"set":{"format":"{{{format}}}"}}"""));
        Assert.Equal(format, Config(after, "num11111").GetProperty("format").GetString());
    }

    [Fact]
    public async Task A_description_is_stored_on_any_type_and_cleared_when_empty()
    {
        await using var h = await SeedAsync();
        Assert.Equal("Hours, not days", Prop(await ReadAsync(await EditAsync(h, "num11111", """{"set":{"description":"Hours, not days"}}""")), "num11111").GetProperty("description").GetString());
        Assert.Equal("When it is due", Prop(await ReadAsync(await EditAsync(h, "dat11111", """{"set":{"description":"When it is due"}}""")), "dat11111").GetProperty("description").GetString());

        Assert.False(Prop(await ReadAsync(await EditAsync(h, "num11111", """{"set":{"description":"  "}}""")), "num11111").TryGetProperty("description", out _));
        Assert.False(Prop(await ReadAsync(await EditAsync(h, "dat11111", """{"clear":["description"]}""")), "dat11111").TryGetProperty("description", out _));
    }

    [Theory]
    [InlineData("medium")]
    [InlineData("iso")]
    [InlineData("long")]
    [InlineData("short")]
    public async Task Every_date_format_is_stored_as_given(string format)
    {
        await using var h = await SeedAsync();
        var config = Prop(await ReadAsync(await EditAsync(h, "dat11111", $$"""{"set":{"format":"{{format}}"} }""")), "dat11111").GetProperty("config");
        Assert.Equal(format, config.GetProperty("format").GetString());
    }

    [Theory]
    [InlineData("currency", "NOK")]
    [InlineData("unit", "km/h")]
    [InlineData("unit", "m\u00b2")]
    public async Task A_currency_and_a_unit_are_set_with_their_format_then_cleared(string format, string value)
    {
        await using var h = await SeedAsync();

        var set = Prop(await ReadAsync(await EditAsync(h, "num11111", $$"""{"set":{"format":"{{format}}","{{format}}":"{{value}}"} }""")), "num11111").GetProperty("config");
        Assert.Equal(format, set.GetProperty("format").GetString());
        Assert.Equal(value, set.GetProperty(format).GetString());

        // The setting stays when another format is chosen, so the format alone brings it back.
        await ReadAsync(await EditAsync(h, "num11111", """{"set":{"format":"plain"}}"""));
        var again = Prop(await ReadAsync(await EditAsync(h, "num11111", $$"""{"set":{"format":"{{format}}"} }""")), "num11111").GetProperty("config");
        Assert.Equal(value, again.GetProperty(format).GetString());

        var cleared = Prop(await ReadAsync(await EditAsync(h, "num11111", $$"""{"clear":["format","{{format}}"]}""")), "num11111").GetProperty("config");
        Assert.False(cleared.TryGetProperty("format", out _));
        Assert.False(cleared.TryGetProperty(format, out _));
    }

    [Fact]
    public async Task Date_settings_are_set_then_cleared()
    {
        await using var h = await SeedAsync();

        var set = await ReadAsync(await EditAsync(h, "dat11111", """{"set":{"format":"iso","hour12":true}}"""));
        Assert.Equal("iso", Config(set, "dat11111").GetProperty("format").GetString());
        Assert.True(Config(set, "dat11111").GetProperty("hour12").GetBoolean());

        var medium = await ReadAsync(await EditAsync(h, "dat11111", """{"set":{"format":"medium","hour12":false}}"""));
        Assert.Equal("medium", Config(medium, "dat11111").GetProperty("format").GetString());
        Assert.False(Config(medium, "dat11111").GetProperty("hour12").GetBoolean());

        var cleared = await ReadAsync(await EditAsync(h, "dat11111", """{"clear":["format","hour12"]}"""));
        Assert.False(Config(cleared, "dat11111").TryGetProperty("format", out _));
        Assert.False(Config(cleared, "dat11111").TryGetProperty("hour12", out _));
    }

    [Fact]
    public async Task A_default_is_set_on_a_status_property_then_cleared()
    {
        await using var h = await SeedAsync();

        var set = await ReadAsync(await EditAsync(h, "sta11111", """{"set":{"default":"opt4todo"}}"""));
        Assert.Equal("opt4todo", Config(set, "sta11111").GetProperty("default").GetString());
        Assert.Equal(5, Config(set, "sta11111").GetProperty("options").GetArrayLength());

        var cleared = await ReadAsync(await EditAsync(h, "sta11111", """{"clear":["default"]}"""));
        Assert.False(Config(cleared, "sta11111").TryGetProperty("default", out _));
        Assert.Equal(5, Config(cleared, "sta11111").GetProperty("options").GetArrayLength());
    }

    [Fact]
    public async Task A_key_set_and_cleared_together_ends_up_set_and_other_keys_stay()
    {
        await using var h = await SeedAsync();
        await EditAsync(h, "num11111", """{"set":{"decimals":2}}""");

        var after = await ReadAsync(await EditAsync(h, "num11111", """{"set":{"format":"percent"},"clear":["format"]}"""));

        Assert.Equal("percent", Config(after, "num11111").GetProperty("format").GetString());
        Assert.Equal(2, Config(after, "num11111").GetProperty("decimals").GetInt32());
    }

    [Fact]
    public async Task A_format_is_checked_against_the_type_the_edit_leaves()
    {
        await using var h = await SeedAsync();

        var after = await ReadAsync(await EditAsync(h, "txt11111", """{"set":{"type":"number","format":"percent"}}"""));
        Assert.Equal("number", Prop(after, "txt11111").GetProperty("type").GetString());
        Assert.Equal("percent", Config(after, "txt11111").GetProperty("format").GetString());

        await AssertRefusedAsync(h, "num11111", """{"set":{"type":"date","format":"percent"}}""", "invalid_request");
    }

    [Theory]
    [InlineData("num11111", """{"set":{"format":"bogus"}}""")]
    [InlineData("num11111", """{"set":{"format":"iso"}}""")]
    [InlineData("num11111", """{"set":{"format":""}}""")]
    [InlineData("num11111", """{"set":{"format":5}}""")]
    [InlineData("dat11111", """{"set":{"format":"percent"}}""")]
    [InlineData("dat11111", """{"set":{"format":"unit"}}""")]
    [InlineData("txt11111", """{"set":{"format":"plain"}}""")]
    [InlineData("title", """{"set":{"format":"plain"}}""")]
    [InlineData("title", """{"set":{"description":"The name"}}""")]
    [InlineData("num11111", """{"set":{"decimals":6}}""")]
    [InlineData("num11111", """{"set":{"decimals":-1}}""")]
    [InlineData("num11111", """{"set":{"decimals":1.5}}""")]
    [InlineData("num11111", """{"set":{"decimals":"2"}}""")]
    [InlineData("num11111", """{"set":{"format":"currency"}}""")]
    [InlineData("num11111", """{"set":{"format":"unit"}}""")]
    [InlineData("num11111", """{"set":{"currency":"usd"}}""")]
    [InlineData("num11111", """{"set":{"currency":"EURO"}}""")]
    [InlineData("num11111", """{"set":{"description":7}}""")]
    [InlineData("num11111", """{"set":{"description":"two\nlines"}}""")]
    [InlineData("num11111", """{"set":{"unit":""}}""")]
    [InlineData("num11111", """{"set":{"unit":" h"}}""")]
    [InlineData("num11111", """{"set":{"unit":"2x"}}""")]
    [InlineData("num11111", """{"set":{"unit":"-h"}}""")]
    [InlineData("num11111", """{"set":{"unit":"thirteen char"}}""")]
    [InlineData("dat11111", """{"set":{"hour12":"yes"}}""")]
    [InlineData("dat11111", """{"set":{"hour12":1}}""")]
    [InlineData("num11111", """{"set":{"format":null}}""")]
    [InlineData("num11111", """{"clear":["name"]}""")]
    [InlineData("num11111", """{"clear":["options"]}""")]
    [InlineData("sta11111", """{"set":{"default":"nope"}}""")]
    [InlineData("sta11111", """{"set":{"default":"opt2todo"}}""")]
    [InlineData("sta11111", """{"set":{"default":5}}""")]
    public async Task A_setting_outside_its_rule_is_refused_and_changes_nothing(string propertyId, string json)
    {
        await using var h = await SeedAsync();
        await AssertRefusedAsync(h, propertyId, json, "invalid_request");
    }

    [Theory]
    [InlineData("txt11111", """{"set":{"decimals":2}}""")]
    [InlineData("dat11111", """{"set":{"decimals":2}}""")]
    [InlineData("txt11111", """{"set":{"currency":"USD"}}""")]
    [InlineData("dat11111", """{"set":{"unit":"h"}}""")]
    [InlineData("num11111", """{"set":{"hour12":true}}""")]
    [InlineData("txt11111", """{"set":{"hour12":false}}""")]
    [InlineData("num11111", """{"set":{"type":"text","decimals":2}}""")]
    [InlineData("dat11111", """{"set":{"type":"number","hour12":true}}""")]
    public async Task Number_and_time_settings_are_refused_on_the_wrong_type(string propertyId, string json)
    {
        await using var h = await SeedAsync();
        await AssertRefusedAsync(h, propertyId, json, "database_property_type");
    }

    [Theory]
    [InlineData("txt11111")]
    [InlineData("num11111")]
    [InlineData("sel11111")]
    public async Task A_default_is_refused_on_a_property_that_is_not_status(string propertyId)
    {
        await using var h = await SeedAsync();
        await AssertRefusedAsync(h, propertyId, """{"set":{"default":"sel1aaaa"}}""", "database_property_type");
    }

    [Fact]
    public async Task A_default_is_refused_when_the_same_edit_moves_the_property_off_status()
    {
        await using var h = await SeedAsync();
        await AssertRefusedAsync(h, "sta11111", """{"set":{"type":"select","default":"opt3todo"}}""", "database_property_type");
    }

    // ---- The starting option of a new row ----------------------------------------------------------

    private static async Task<JsonElement> NewRowAsync(DatabaseHttpHarness h, string json = "{}") =>
        (await ReadAsync(await h.Client.PostAsync("/api/databases/db-1/rows", Body(json)))).GetProperty("values");

    [Fact]
    public async Task A_new_row_starts_on_the_default_option()
    {
        await using var h = await SeedAsync();
        await EditAsync(h, "sta11111", """{"set":{"default":"opt5doin"}}""");

        var values = await NewRowAsync(h);

        Assert.Equal("status", values.GetProperty("sta11111").GetProperty("t").GetString());
        Assert.Equal("opt5doin", values.GetProperty("sta11111").GetProperty("v").GetString());
    }

    [Fact]
    public async Task With_no_default_a_new_row_starts_on_the_first_live_todo_option()
    {
        await using var h = await SeedAsync();

        var values = await NewRowAsync(h);

        Assert.Equal("opt3todo", values.GetProperty("sta11111").GetProperty("v").GetString());
        Assert.False(values.TryGetProperty("sel11111", out _));
    }

    [Fact]
    public async Task Clearing_the_status_property_on_create_gives_a_row_with_no_status()
    {
        await using var h = await SeedAsync();

        var values = await NewRowAsync(h, """{"clear":["sta11111"]}""");

        Assert.False(values.TryGetProperty("sta11111", out _));
    }

    [Fact]
    public async Task Without_clear_the_status_default_still_applies_on_create()
    {
        await using var h = await SeedAsync();

        var values = await NewRowAsync(h, """{"clear":["sel11111"]}""");

        Assert.Equal("opt3todo", values.GetProperty("sta11111").GetProperty("v").GetString());
    }

    [Theory]
    [InlineData("""{"clear":["nope1111"]}""", "unknown_property")]
    [InlineData("""{"clear":["sta11111"],"cells":{"sta11111":{"t":"status","v":"opt1done"}}}""", "invalid_request")]
    public async Task A_bad_clear_on_create_is_refused(string json, string code)
    {
        await using var h = await SeedAsync();

        var response = await h.Client.PostAsync("/api/databases/db-1/rows", Body(json));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(code, (await ReadAsync(response)).GetProperty("error").GetString());
    }

    [Fact]
    public async Task A_default_naming_a_deleted_option_reads_as_no_default()
    {
        await using var h = await SeedAsync();
        await EditAsync(h, "sta11111", """{"set":{"default":"opt4todo"}}""");
        await h.Client.PutAsync("/api/databases/db-1/properties/sta11111/options/opt4todo", Body("""{"set":{"deleted":true}}"""));

        var values = await NewRowAsync(h);

        Assert.Equal("opt3todo", values.GetProperty("sta11111").GetProperty("v").GetString());
    }

    [Fact]
    public async Task With_no_live_todo_option_a_new_row_has_no_status_cell()
    {
        const string properties =
            """
            [
              {"id":"title","name":"Name","type":"title","config":{}},
              {"id":"sta11111","name":"State","type":"status","config":{"options":[
                {"id":"opt1done","name":"Done","group":"done"},
                {"id":"opt2todo","name":"Later","group":"todo","deleted":true}]}}
            ]
            """;
        await using var h = await SeedAsync(properties);

        var values = await NewRowAsync(h);

        Assert.False(values.TryGetProperty("sta11111", out _));
    }

    [Fact]
    public async Task A_status_cell_in_the_request_is_kept_and_a_deleted_status_property_is_left_alone()
    {
        await using var h = await SeedAsync();

        var given = await NewRowAsync(h, """{"cells":{"sta11111":{"t":"status","v":"opt1done"}}}""");
        Assert.Equal("opt1done", given.GetProperty("sta11111").GetProperty("v").GetString());

        await EditAsync(h, "sta11111", """{"set":{"deleted":true}}""");
        var after = await NewRowAsync(h);
        Assert.False(after.TryGetProperty("sta11111", out _));
    }

    // ---- A type change keeps text values as options ------------------------------------------------

    private static Dictionary<string, CellValue> Text(string value) => Cells("txt11111", new TextCell("text", value));

    private static async Task<DatabaseHttpHarness> SeedTextRowsAsync() => await SeedAsync(
        Properties,
        ("r0", Text("Red")),
        ("r1", Text("  Apple ")),
        ("r2", Text("Apple")),
        ("r3", Text(new string('x', 201))),
        ("r4", Text("Blue")),
        ("r5", Text("   ")),
        ("r6", Cells("num11111", new NumberCell(4))),
        ("r7", null));

    private static void AssertMulti(string[] expected, CellValue? actual) =>
        Assert.Equal(expected, Assert.IsType<MultiCell>(actual).OptionIds);

    private static string[] OptionNames(JsonElement property) =>
        [.. property.GetProperty("config").GetProperty("options").EnumerateArray().Select(o => o.GetProperty("name").GetString()!)];

    private static async Task<CellValue?> CellAsync(DatabaseHttpHarness h, string row, string property) =>
        (await h.Databases.GetRowAsync(row))!.Values.GetValueOrDefault(property);

    [Fact]
    public async Task Changing_text_to_select_makes_one_option_per_distinct_value_and_rewrites_the_cells()
    {
        await using var h = await SeedTextRowsAsync();
        var stamps = new Dictionary<string, DateTimeOffset>();
        foreach (var id in new[] { "r0", "r1", "r2", "r3", "r4", "r5", "r6", "r7" })
            stamps[id] = (await h.Databases.GetRowAsync(id))!.UpdatedAt;

        var after = await ReadAsync(await EditAsync(h, "txt11111", """{"set":{"type":"select"}}"""));

        var property = Prop(after, "txt11111");
        Assert.Equal("select", property.GetProperty("type").GetString());
        Assert.Equal(["Red", "Apple", "Blue"], OptionNames(property));
        var ids = property.GetProperty("config").GetProperty("options").EnumerateArray().ToDictionary(o => o.GetProperty("name").GetString()!, o => o.GetProperty("id").GetString()!);
        Assert.Equal(3, ids.Values.Distinct().Count());
        Assert.All(property.GetProperty("config").GetProperty("options").EnumerateArray(), o =>
        {
            Assert.False(o.TryGetProperty("color", out _));
            Assert.False(o.TryGetProperty("group", out _));
        });

        Assert.Equal(new OptionCell("select", ids["Red"]), await CellAsync(h, "r0", "txt11111"));
        Assert.Equal(new OptionCell("select", ids["Apple"]), await CellAsync(h, "r1", "txt11111"));
        Assert.Equal(new OptionCell("select", ids["Apple"]), await CellAsync(h, "r2", "txt11111"));
        Assert.Equal(new TextCell("text", new string('x', 201)), await CellAsync(h, "r3", "txt11111"));
        Assert.Equal(new OptionCell("select", ids["Blue"]), await CellAsync(h, "r4", "txt11111"));
        Assert.Equal(new TextCell("text", "   "), await CellAsync(h, "r5", "txt11111"));
        Assert.Null(await CellAsync(h, "r7", "txt11111"));
        Assert.Equal(new NumberCell(4), await CellAsync(h, "r6", "num11111"));
        foreach (var (id, stamp) in stamps)
            Assert.Equal(stamp, (await h.Databases.GetRowAsync(id))!.UpdatedAt);
    }

    [Fact]
    public async Task An_existing_live_option_with_the_same_name_is_reused_and_a_deleted_one_is_not()
    {
        await using var h = await SeedAsync(
            Properties,
            ("r0", Cells("sel11111", new TextCell("text", "Red"))),
            ("r1", Cells("sel11111", new TextCell("text", "Blue"))));

        var after = await ReadAsync(await EditAsync(h, "sel11111", """{"set":{"type":"multi"}}"""));

        var names = OptionNames(Prop(after, "sel11111"));
        Assert.Equal(["Red", "Blue", "Green", "Blue"], names);
        var options = Prop(after, "sel11111").GetProperty("config").GetProperty("options").EnumerateArray().ToList();
        AssertMulti(["sel1aaaa"], await CellAsync(h, "r0", "sel11111"));
        var minted = options[3].GetProperty("id").GetString()!;
        Assert.NotEqual("sel2bbbb", minted);
        AssertMulti([minted], await CellAsync(h, "r1", "sel11111"));
    }

    [Fact]
    public async Task A_type_change_with_new_options_reuses_the_new_option_a_value_matches()
    {
        await using var h = await SeedAsync(Properties, ("r0", Text("Fresh")), ("r1", Text("Fresh")));

        var after = await ReadAsync(await EditAsync(h, "txt11111", """{"set":{"type":"select","options":[{"name":"Fresh"}]}}"""));

        var property = Prop(after, "txt11111");
        Assert.Equal(["Fresh"], OptionNames(property));
        var id = property.GetProperty("config").GetProperty("options")[0].GetProperty("id").GetString()!;
        Assert.Equal(new OptionCell("select", id), await CellAsync(h, "r0", "txt11111"));
        Assert.Equal(new OptionCell("select", id), await CellAsync(h, "r1", "txt11111"));
    }

    [Fact]
    public async Task Changing_to_multi_splits_on_comma_space_trims_drops_empties_and_removes_repeats()
    {
        await using var h = await SeedAsync(
            Properties,
            ("r0", Text("a, b, a")),
            ("r1", Text("b,  c , , d")),
            ("r2", Text("a,b")),
            ("r3", Text(", ")),
            ("r4", Text("e, " + new string('y', 201))));

        var after = await ReadAsync(await EditAsync(h, "txt11111", """{"set":{"type":"multi"}}"""));

        var property = Prop(after, "txt11111");
        Assert.Equal(["a", "b", "c", "d", "a,b"], OptionNames(property));
        var ids = property.GetProperty("config").GetProperty("options").EnumerateArray().Select(o => o.GetProperty("id").GetString()!).ToList();
        AssertMulti([ids[0], ids[1]], await CellAsync(h, "r0", "txt11111"));
        AssertMulti([ids[1], ids[2], ids[3]], await CellAsync(h, "r1", "txt11111"));
        AssertMulti([ids[4]], await CellAsync(h, "r2", "txt11111"));
        Assert.Equal(new TextCell("text", ", "), await CellAsync(h, "r3", "txt11111"));
        Assert.Equal(new TextCell("text", "e, " + new string('y', 201)), await CellAsync(h, "r4", "txt11111"));
    }

    [Fact]
    public async Task Changing_to_status_gives_new_and_ungrouped_options_the_todo_group()
    {
        await using var h = await SeedAsync(
            Properties,
            ("r0", Cells("sel11111", new TextCell("text", "Fresh"))),
            ("r1", Cells("sel11111", new OptionCell("select", "sel1aaaa"))));

        var after = await ReadAsync(await EditAsync(h, "sel11111", """{"set":{"type":"status"}}"""));

        var options = Prop(after, "sel11111").GetProperty("config").GetProperty("options").EnumerateArray().ToList();
        Assert.Equal(4, options.Count);
        Assert.All(options, o => Assert.Equal("todo", o.GetProperty("group").GetString()));
        Assert.Equal(new OptionCell("status", options[3].GetProperty("id").GetString()!), await CellAsync(h, "r0", "sel11111"));
        Assert.Equal(new OptionCell("select", "sel1aaaa"), await CellAsync(h, "r1", "sel11111"));
    }

    [Fact]
    public async Task Existing_option_cells_stay_and_a_change_to_the_same_type_makes_nothing()
    {
        await using var h = await SeedAsync(
            Properties,
            ("r0", Cells("sel11111", new OptionCell("select", "sel3cccc"))),
            ("r1", Cells("sel11111", new TextCell("text", "Stray"))));

        var same = await ReadAsync(await EditAsync(h, "sel11111", """{"set":{"type":"select","name":"Pick one"}}"""));
        Assert.Equal(3, OptionNames(Prop(same, "sel11111")).Length);
        Assert.Equal(new TextCell("text", "Stray"), await CellAsync(h, "r1", "sel11111"));

        var multi = await ReadAsync(await EditAsync(h, "sel11111", """{"set":{"type":"multi"}}"""));
        Assert.Equal(new OptionCell("select", "sel3cccc"), await CellAsync(h, "r0", "sel11111"));
        Assert.Equal(4, OptionNames(Prop(multi, "sel11111")).Length);
    }

    [Fact]
    public async Task A_row_in_the_trash_is_converted_too()
    {
        await using var h = new DatabaseHttpHarness(realTrash: true);
        await h.StartAsync();
        var host = new Note
        {
            NoteId = "host",
            Title = "Tasks page",
            Blocks = [new Block { Type = BlockType.Database, Payload = new DatabasePayload("db-1"), Spans = [InlineSpan.Plain(string.Empty)] }],
        };
        var record = new DatabaseRecord("db-1", "host", DatabaseNames.PlacementPage, string.Empty, DatabaseSchemaCodec.DecodeProperties(Properties), DatabaseSchemaCodec.DecodeViews(Views), default, default);
        var created = await h.Databases.CreateAsync(record, host, [new NewRow(new Note { NoteId = "r0", Title = string.Empty }, Text("Held"))]);
        Assert.True(created.IsSuccess, created.ErrorMessage);
        Assert.Equal(HttpStatusCode.OK, (await h.Client.PostAsync("/api/databases/db-1/rows/trash", Body("""{"noteIds":["r0"]}"""))).StatusCode);

        await EditAsync(h, "txt11111", """{"set":{"type":"select"}}""");

        Assert.IsType<OptionCell>(await CellAsync(h, "r0", "txt11111"));
    }

    [Fact]
    public async Task A_refused_type_change_rewrites_no_cells()
    {
        await using var h = await SeedTextRowsAsync();

        await AssertRefusedAsync(h, "txt11111", """{"set":{"type":"select","default":"x"}}""", "database_property_type");

        Assert.Equal(new TextCell("text", "Red"), await CellAsync(h, "r0", "txt11111"));
    }
}
