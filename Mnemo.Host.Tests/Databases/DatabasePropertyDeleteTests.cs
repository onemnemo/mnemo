using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Databases.Model;
using static Mnemo.Host.Tests.Databases.DatabaseHttp;

namespace Mnemo.Host.Tests.Databases;

/// <c>DELETE /api/databases/{id}/properties/{propertyId}</c> over a real store and trash. Only a property already
/// marked deleted is removed. It leaves the schema, every view and every row including held ones. No row's edit time
/// changes.
public sealed class DatabasePropertyDeleteTests
{
    private const string Properties =
        """
        [
          {"id":"title","name":"Name","type":"title","config":{}},
          {"id":"live1111","name":"Live","type":"text","config":{}},
          {"id":"gone1111","name":"Gone","type":"text","config":{},"deleted":true,"zzz":1},
          {"id":"rawp1111","name":5,"deleted":true}
        ]
        """;

    private const string Views =
        """
        [
          {"id":"vw111111","name":"Table","layout":"table","order":"i",
           "filters":[
             {"id":"flt11111","propertyId":"gone1111","condition":"contains","value":"a"},
             {"id":"flt22222","propertyId":"live1111","condition":"is_empty"},
             {"id":"rawf1111","condition":5,"propertyId":"gone1111"}],
           "sorts":[
             {"id":"srt11111","propertyId":"gone1111","direction":"asc"},
             {"id":"srt22222","propertyId":"live1111","direction":"desc"}],
           "group":{"propertyId":"gone1111","hideEmpty":true},
           "visible":["title","gone1111","live1111"],
           "widths":{"title":200,"gone1111":120,"live1111":90},
           "calcs":{"gone1111":"count_all","live1111":"count_values"},
           "openIn":"peek","ownerBlockId":null},
          {"id":"vw222222","name":"Other","layout":"table","order":"j","filters":[],"sorts":[],"group":{"propertyId":"live1111"},"openIn":"peek","ownerBlockId":null},
          {"id":"vw333333","name":7,"calcs":{"gone1111":"sum"}}
        ]
        """;

    private static async Task<DatabaseHttpHarness> SeedAsync()
    {
        var rows = Enumerable.Range(0, 3).Select(i => new NewRow(
            new Note { NoteId = $"r{i}", Title = string.Empty },
            new Dictionary<string, CellValue>
            {
                ["gone1111"] = new TextCell("text", $"gone {i}"),
                ["live1111"] = new TextCell("text", $"live {i}"),
            })).ToList();
        return await StartWithDatabaseAsync(Properties, Views, rows, realTrash: true);
    }

    private static Task<HttpResponseMessage> DeleteAsync(DatabaseHttpHarness h, string propertyId, string databaseId = "db-1") =>
        h.Client.DeleteAsync($"/api/databases/{databaseId}/properties/{propertyId}");

    private static async Task<JsonElement> GetAsync(DatabaseHttpHarness h) =>
        await ReadAsync(await h.Client.GetAsync("/api/databases/db-1"));

    private static bool SameJson(JsonElement a, string json)
    {
        var node = JsonNode.Parse(a.GetRawText());
        if (node is JsonObject obj)
            obj.Remove("previous");
        return JsonNode.DeepEquals(node, JsonNode.Parse(json));
    }

    [Fact]
    public async Task A_deleted_property_leaves_the_schema_every_view_and_every_row_including_held_ones()
    {
        await using var h = await SeedAsync();
        var trashed = await h.Client.PostAsync(
            "/api/databases/db-1/rows/trash",
            new StringContent("""{"noteIds":["r1"]}""", Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.OK, trashed.StatusCode);
        var before = new Dictionary<string, DatabaseRow>();
        foreach (var id in new[] { "r0", "r1", "r2" })
            before[id] = (await h.Databases.GetRowAsync(id))!;

        var answered = await ReadAsync(await DeleteAsync(h, "gone1111"));

        Assert.True(SameJson(answered, (await GetAsync(h)).GetRawText()));
        var ids = answered.GetProperty("properties").EnumerateArray().Select(p => p.GetProperty("id").GetString()).ToArray();
        Assert.Equal(["title", "live1111", "rawp1111"], ids);

        var view = View(answered, "vw111111");
        Assert.True(SameJson(view.GetProperty("visible"), """["title","live1111"]"""));
        Assert.True(SameJson(view.GetProperty("widths"), """{"title":200,"live1111":90}"""));
        Assert.True(SameJson(view.GetProperty("calcs"), """{"live1111":"count_values"}"""));
        Assert.True(SameJson(view.GetProperty("filters"), """[{"id":"flt22222","propertyId":"live1111","condition":"is_empty"},{"id":"rawf1111","condition":5,"propertyId":"gone1111"}]"""));
        Assert.True(SameJson(view.GetProperty("sorts"), """[{"id":"srt22222","propertyId":"live1111","direction":"desc"}]"""));
        Assert.Equal(JsonValueKind.Null, view.GetProperty("group").ValueKind);
        Assert.True(SameJson(View(answered, "vw222222").GetProperty("group"), """{"propertyId":"live1111"}"""));
        Assert.True(SameJson(View(answered, "vw333333"), """{"id":"vw333333","name":7,"calcs":{"gone1111":"sum"}}"""));

        foreach (var id in new[] { "r0", "r1", "r2" })
        {
            var row = (await h.Databases.GetRowAsync(id))!;
            Assert.DoesNotContain("gone1111", row.Values.Keys);
            Assert.Equal(before[id].Values["live1111"], row.Values["live1111"]);
            Assert.Equal(before[id].UpdatedAt, row.UpdatedAt);
        }

        Assert.Equal(1, (await h.Store.HeldNoteIdsAsync()).Count);
    }

    [Fact]
    public async Task Deleting_a_property_stamps_the_database_and_raises_one_committed_notice()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);
        var notices = 0;
        h.Databases.Committed += (_, _) => notices++;
        await Task.Delay(50);

        var answered = await ReadAsync(await DeleteAsync(h, "gone1111"));

        Assert.True(answered.GetProperty("updatedAt").GetDateTimeOffset() > before.GetProperty("updatedAt").GetDateTimeOffset());
        Assert.Equal(1, notices);
    }

    [Fact]
    public async Task A_live_property_the_name_property_and_a_raw_property_are_refused_and_nothing_changes()
    {
        await using var h = await SeedAsync();
        var before = await GetAsync(h);

        await AssertErrorAsync(await DeleteAsync(h, "live1111"), HttpStatusCode.Conflict, "database_property_live");
        await AssertErrorAsync(await DeleteAsync(h, "title"), HttpStatusCode.BadRequest, "database_property_reserved");
        await AssertErrorAsync(await DeleteAsync(h, "rawp1111"), HttpStatusCode.BadRequest, "database_element_readonly");

        Assert.True(SameJson(await GetAsync(h), before.GetRawText()));
        Assert.Contains("gone1111", (await h.Databases.GetRowAsync("r0"))!.Values.Keys);
    }

    [Fact]
    public async Task A_missing_property_or_database_is_a_404()
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(await DeleteAsync(h, "ghost"), HttpStatusCode.NotFound, "unknown_property");
        await AssertErrorAsync(await DeleteAsync(h, "gone1111", "nope"), HttpStatusCode.NotFound, "unknown_database");
    }

    [Fact]
    public async Task Deleting_the_same_property_twice_is_a_404_the_second_time()
    {
        await using var h = await SeedAsync();

        await ReadAsync(await DeleteAsync(h, "gone1111"));

        await AssertErrorAsync(await DeleteAsync(h, "gone1111"), HttpStatusCode.NotFound, "unknown_property");
    }
}
