using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Databases.Model;
using Xunit;

namespace Mnemo.Host.Tests.Databases;

/// <summary>
/// <c>POST /api/databases/{id}/properties/{propertyId}/duplicate</c> over a real store: the copy sits beside the
/// original with its settings and values, its options have ids of their own, and undoing it hides the copy.
/// </summary>
public sealed class DatabasePropertyDuplicateTests
{
    private const string Properties =
        """
        [
          {"id":"title","name":"Name","type":"title","config":{}},
          {"id":"num11111","name":"Budget","type":"number","config":{"format":"separators","decimals":2,"later":"x"},"zzz":{"keep":1}},
          {"id":"sta11111","name":"State","type":"status","config":{"default":"sta1bbbb","options":[
            {"id":"sta1aaaa","name":"Start","group":"todo","color":"red"},
            {"id":"sta1bbbb","name":"Busy","group":"doing"},
            {"id":"sta1cccc","name":"Old","group":"done","deleted":true},
            {"id":"raw1dddd","name":5}]}},
          {"id":"mul11111","name":"Tags","type":"multi","config":{"options":[{"id":"mul1aaaa","name":"One"},{"id":"mul1bbbb","name":"Two"}]}},
          {"id":"gone1111","name":"Gone","type":"text","config":{},"deleted":true},
          {"id":"fut11111","name":"Future","type":"hologram","config":{}},
          {"id":"raw11111","name":5}
        ]
        """;

    private const string Views =
        """
        [
          {"id":"vw111111","name":"Table","layout":"table","order":"i","visible":["title","sta11111","num11111"],"widths":{"sta11111":200}},
          {"id":"vw222222","name":"All","layout":"table","order":"j"}
        ]
        """;

    private static async Task<DatabaseHttpHarness> SeedAsync()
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
            DatabaseSchemaCodec.DecodeViews(Views),
            default,
            default);
        var created = await h.Databases.CreateAsync(record, host, [.. Enumerable.Range(0, 4).Select(i => new NewRow(new Note { NoteId = $"r{i}", Title = string.Empty }))]);
        Assert.True(created.IsSuccess, created.ErrorMessage);
        await SetAsync(h, "r0", new() { ["num11111"] = new NumberCell(12.5), ["sta11111"] = new OptionCell("status", "sta1aaaa"), ["mul11111"] = new MultiCell(["mul1bbbb", "mul1aaaa"]) });
        await SetAsync(h, "r1", new() { ["sta11111"] = new OptionCell("status", "raw1dddd"), ["mul11111"] = new MultiCell(["mul1aaaa", "unknown1"]) });
        // The store refuses to write a cell it cannot read, so this one is written past it.
        await using var conn = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={h.DatabasePath};Pooling=False");
        await conn.OpenAsync();
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """UPDATE DatabaseRows SET ValuesJson = '{"num11111":{"t":"mystery","v":1}}' WHERE NoteId = 'r2'""";
        Assert.Equal(1, await cmd.ExecuteNonQueryAsync());
        return h;
    }

    private static async Task SetAsync(DatabaseHttpHarness h, string rowId, Dictionary<string, CellValue> values) =>
        Assert.NotNull(await h.Databases.UpdateRowAsync(rowId, row => row with { Values = values }));

    private static async Task<JsonElement> PostAsync(DatabaseHttpHarness h, string path, string json, HttpStatusCode expected = HttpStatusCode.OK)
    {
        var response = await h.Client.PostAsync("/api/databases/db-1" + path, new StringContent(json, Encoding.UTF8, "application/json"));
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expected, $"{(int)response.StatusCode}: {text}");
        using var document = JsonDocument.Parse(text);
        return document.RootElement.Clone();
    }

    private static List<JsonElement> List(JsonElement database, string key) => [.. database.GetProperty(key).EnumerateArray()];

    private static string Id(JsonElement element) => element.GetProperty("id").GetString()!;

    private static JsonElement ById(JsonElement database, string key, string id) => List(database, key).First(e => Id(e) == id);

    private static string[] Visible(JsonElement database, string viewId) =>
        [.. ById(database, "views", viewId).GetProperty("visible").EnumerateArray().Select(v => v.GetString()!)];

    private static async Task<IReadOnlyDictionary<string, CellValue>> ValuesAsync(DatabaseHttpHarness h, string rowId) =>
        (await h.Databases.GetRowAsync(rowId))!.Values;

    /// <summary>Duplicates and answers with the database and the id of the copy, which is always right after the original.</summary>
    private static async Task<(JsonElement Database, string CopyId)> DuplicateAsync(DatabaseHttpHarness h, string propertyId, string? viewId = "vw111111")
    {
        var body = viewId is null ? """{"name":"Copy"}""" : $$"""{"name":"Copy","viewId":"{{viewId}}"}""";
        var database = await PostAsync(h, $"/properties/{propertyId}/duplicate", body);
        var properties = List(database, "properties");
        return (database, Id(properties[properties.FindIndex(p => Id(p) == propertyId) + 1]));
    }

    [Fact]
    public async Task A_copy_has_the_settings_and_the_values_of_the_original()
    {
        await using var h = await SeedAsync();

        var (database, copyId) = await DuplicateAsync(h, "num11111");

        var copy = ById(database, "properties", copyId);
        Assert.Equal("Copy", copy.GetProperty("name").GetString());
        Assert.Equal("number", copy.GetProperty("type").GetString());
        Assert.Equal("""{"format":"separators","decimals":2,"later":"x"}""", copy.GetProperty("config").GetRawText());
        Assert.Equal(1, copy.GetProperty("zzz").GetProperty("keep").GetInt32());

        var first = await ValuesAsync(h, "r0");
        Assert.Equal(new NumberCell(12.5), first[copyId]);
        Assert.Equal(new NumberCell(12.5), first["num11111"]);
        Assert.False((await ValuesAsync(h, "r1")).ContainsKey(copyId));
        // One this version cannot read is left out, and stays in the original.
        var unread = await ValuesAsync(h, "r2");
        Assert.False(unread.ContainsKey(copyId));
        Assert.IsType<RawCell>(unread["num11111"]);
    }

    [Fact]
    public async Task Copied_options_have_ids_of_their_own_and_the_values_and_the_default_follow_them()
    {
        await using var h = await SeedAsync();

        var (database, copyId) = await DuplicateAsync(h, "sta11111");

        var config = ById(database, "properties", copyId).GetProperty("config");
        var options = config.GetProperty("options").EnumerateArray().ToList();
        Assert.Equal(["Start", "Busy"], options.Select(o => o.GetProperty("name").GetString()));
        Assert.Equal("red", options[0].GetProperty("color").GetString());
        Assert.DoesNotContain(options, option => Id(option) is "sta1aaaa" or "sta1bbbb");
        Assert.Equal(Id(options[1]), config.GetProperty("default").GetString());
        Assert.Equal(new OptionCell("status", Id(options[0])), (await ValuesAsync(h, "r0"))[copyId]);
        Assert.False((await ValuesAsync(h, "r1")).ContainsKey(copyId));
        Assert.Equal(new OptionCell("status", "raw1dddd"), (await ValuesAsync(h, "r1"))["sta11111"]);

        var (tagged, tagsId) = await DuplicateAsync(h, "mul11111", viewId: null);
        var tags = ById(tagged, "properties", tagsId).GetProperty("config").GetProperty("options").EnumerateArray().Select(Id).ToList();
        Assert.Equal([tags[1], tags[0]], Assert.IsType<MultiCell>((await ValuesAsync(h, "r0"))[tagsId]).OptionIds);
        Assert.Equal([tags[0]], Assert.IsType<MultiCell>((await ValuesAsync(h, "r1"))[tagsId]).OptionIds);
    }

    [Fact]
    public async Task A_copy_shows_beside_the_original_in_the_view_it_was_made_from_only()
    {
        await using var h = await SeedAsync();

        var (database, copyId) = await DuplicateAsync(h, "sta11111");

        Assert.Equal(["title", "sta11111", copyId, "num11111"], Visible(database, "vw111111"));
        Assert.DoesNotContain(copyId, Visible(database, "vw222222"));
        Assert.Contains("sta11111", Visible(database, "vw222222"));
    }

    [Fact]
    public async Task Undoing_a_copy_hides_it_and_redoing_it_brings_the_values_back()
    {
        await using var h = await SeedAsync();
        var (database, copyId) = await DuplicateAsync(h, "num11111");
        Assert.Equal([copyId], database.GetProperty("previous").GetProperty("addedProperties").EnumerateArray().Select(v => v.GetString()));
        Assert.False(database.GetProperty("previous").TryGetProperty("cells", out _));

        var undone = (await PostAsync(h, "/schema/restore", $$$"""{"changes":[{"kind":"property","propertyId":"{{{copyId}}}","expect":{},"set":{"deleted":true}}]}""")).GetProperty("database");
        Assert.True(ById(undone, "properties", copyId).GetProperty("deleted").GetBoolean());

        await PostAsync(h, "/schema/restore", $$$"""{"changes":[{"kind":"property","propertyId":"{{{copyId}}}","expect":{"deleted":true},"set":{"deleted":false}}]}""");
        Assert.Equal(new NumberCell(12.5), (await ValuesAsync(h, "r0"))[copyId]);
    }

    [Theory]
    [InlineData("title", """{"name":"x"}""", HttpStatusCode.BadRequest, "invalid_request")]
    [InlineData("raw11111", """{"name":"x"}""", HttpStatusCode.BadRequest, "database_element_readonly")]
    [InlineData("fut11111", """{"name":"x"}""", HttpStatusCode.BadRequest, "database_element_readonly")]
    [InlineData("gone1111", """{"name":"x"}""", HttpStatusCode.NotFound, "unknown_property")]
    [InlineData("nope1234", """{"name":"x"}""", HttpStatusCode.NotFound, "unknown_property")]
    [InlineData("num11111", """{"name":"x","viewId":"nope1234"}""", HttpStatusCode.NotFound, "unknown_view")]
    [InlineData("num11111", "{}", HttpStatusCode.BadRequest, "invalid_request")]
    public async Task Refuses_what_it_cannot_copy(string propertyId, string body, HttpStatusCode status, string code)
    {
        await using var h = await SeedAsync();

        var answer = await PostAsync(h, $"/properties/{propertyId}/duplicate", body, status);

        Assert.Equal(code, answer.GetProperty("error").GetString());
        Assert.Equal(7, (await h.Databases.GetAsync("db-1"))!.Properties.Count);
    }
}
