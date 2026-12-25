using System.Text;
using System.Text.Json.Nodes;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Databases.Model;

namespace Mnemo.Host.Tests.Databases;

/// <summary>
/// Undoes an edit from every route that changes the schema of a database and compares the whole database
/// with the one before the edit. The undo is built from the answer the way <c>schemaSteps</c> does it in
/// <c>mnemo-web/src/databases/history-schema.ts</c>.
/// </summary>
public sealed class DatabaseUndoTests
{
    private const string Properties =
        """
        [
          {"id":"title","name":"Name","type":"title","config":{}},
          {"id":"txt11111","name":"Notes","type":"text","description":"Free text","config":{},"zzz":{"keep":1}},
          {"id":"num11111","name":"Count","type":"number","config":{"format":"plain","decimals":2,"zzz":3}},
          {"id":"sel11111","name":"Pick","type":"select","config":{"default":"opt22222","options":[
            {"id":"opt11111","name":"One","color":"red","zzz":true},
            {"id":"opt22222","name":"Two"},
            {"id":"opt33333","name":"Three"}]}},
          {"id":"sta11111","name":"State","type":"status","config":{"options":[
            {"id":"opt44444","name":"To do","group":"todo"},
            {"id":"opt55555","name":"Done","group":"done"}]}}
        ]
        """;

    private const string Views =
        """
        [
          {"id":"vw111111","name":"Table","layout":"table","order":"i",
           "filters":[
             {"id":"flt11111","propertyId":"txt11111","condition":"contains","value":"a","zzz":1},
             {"id":"flt22222","propertyId":"sel11111","condition":"is","value":["opt11111"]}],
           "sorts":[
             {"id":"srt11111","propertyId":"title","direction":"asc","zzz":1},
             {"id":"srt22222","propertyId":"num11111","direction":"desc"}],
           "group":{"propertyId":"sel11111"},"visible":["title","txt11111","sel11111"],"widths":{"title":200},"openIn":"peek","ownerBlockId":null,"zzz":{"keep":1}},
          {"id":"vw222222","name":"All","layout":"table","order":"j","filters":[],"sorts":[],"group":null,"widths":{},"openIn":"peek","ownerBlockId":null},
          {"id":"vw333333","name":"Last","layout":"list","order":"k","filters":[],"sorts":[],"openIn":"peek"}
        ]
        """;

    private const string Cells =
        """
        {
          "txt11111":{"t":"text","v":"12"},
          "num11111":{"t":"number","v":3},
          "sel11111":{"t":"select","v":"opt11111"},
          "sta11111":{"t":"status","v":"opt44444"}
        }
        """;

    private const string Property = "/properties/{propertyId}";
    private const string Option = Property + "/options/{optionId}";
    private const string View = "/views/{viewId}";
    private const string Filter = View + "/filters/{filterId}";
    private const string Sort = View + "/sorts/{sortId}";

    /// <summary>The route pattern, the path and the body of each edit.</summary>
    public static TheoryData<string, string, string, string> Edits { get; } = new()
    {
        { "PUT", "/title", "/title", """{"title":"New"}""" },

        { "POST", "/properties", "/properties", """{"name":"More","type":"text"}""" },
        { "POST", "/properties", "/properties", """{"name":"More","type":"select","viewId":"vw111111","afterPropertyId":"title","options":[{"name":"A"},{"name":"B"}]}""" },
        { "POST", "/properties", "/properties", """{"name":"More","type":"text","viewId":"vw222222","atStart":true}""" },
        { "POST", Property + "/duplicate", "/properties/sel11111/duplicate", """{"name":"Copy","viewId":"vw111111"}""" },
        { "PUT", Property, "/properties/title", """{"set":{"name":"Task"}}""" },
        { "PUT", Property, "/properties/txt11111", """{"set":{"name":"Text"},"clear":["description"]}""" },
        { "PUT", Property, "/properties/num11111", """{"set":{"format":"percent","unit":"kg"},"clear":["decimals"]}""" },
        { "PUT", Property, "/properties/txt11111", """{"set":{"type":"number"}}""" },
        { "PUT", Property, "/properties/txt11111", """{"set":{"type":"select"}}""" },
        { "PUT", Property, "/properties/sel11111", """{"set":{"type":"text"}}""" },
        { "PUT", Property, "/properties/sel11111", """{"set":{"options":[{"name":"Four"},{"name":"Five"}]}}""" },
        { "PUT", Property, "/properties/sel11111", """{"clear":["default"]}""" },
        { "PUT", Property, "/properties/sel11111", """{"set":{"deleted":true}}""" },
        { "POST", Property + "/options", "/properties/sel11111/options", """{"name":"Four","afterOptionId":"opt11111"}""" },
        { "PUT", Option, "/properties/sel11111/options/opt11111", """{"set":{"name":"Uno"},"clear":["color"]}""" },
        { "PUT", Option, "/properties/sel11111/options/opt11111", """{"set":{"deleted":true}}""" },
        { "PUT", Option, "/properties/sta11111/options/opt44444", """{"set":{"group":"doing"}}""" },
        { "PUT", Option + "/position", "/properties/sel11111/options/opt33333/position", "{}" },
        { "PUT", Option + "/position", "/properties/sel11111/options/opt11111/position", """{"afterOptionId":"opt33333"}""" },

        { "POST", "/views", "/views", """{"name":"More","layout":"board"}""" },
        { "PUT", View, "/views/vw111111", """{"set":{"name":"First","layout":"list","openIn":"page"}}""" },
        { "PUT", View, "/views/vw111111", """{"set":{"visible":["title"],"widths":{"title":90,"txt11111":80}},"clear":["group"]}""" },
        { "PUT", View, "/views/vw222222", """{"set":{"group":{"propertyId":"sta11111"},"visible":["title"]}}""" },
        { "DELETE", View, "/views/vw111111", "" },
        { "DELETE", View, "/views/vw333333", "" },
        { "PUT", View + "/position", "/views/vw333333/position", "{}" },
        { "PUT", View + "/position", "/views/vw111111/position", """{"afterViewId":"vw222222"}""" },
        { "POST", View + "/duplicate", "/views/vw111111/duplicate", "" },
        { "POST", View + "/filters", "/views/vw222222/filters", """{"propertyId":"txt11111","condition":"contains","value":"x"}""" },
        { "PUT", Filter, "/views/vw111111/filters/flt11111", """{"set":{"condition":"is_empty"},"clear":["value"]}""" },
        { "DELETE", Filter, "/views/vw111111/filters/flt11111", "" },
        { "POST", View + "/sorts", "/views/vw111111/sorts", """{"propertyId":"sta11111","direction":"asc"}""" },
        { "PUT", Sort, "/views/vw111111/sorts/srt11111", """{"set":{"direction":"desc"}}""" },
        { "PUT", Sort + "/position", "/views/vw111111/sorts/srt22222/position", "{}" },
        { "DELETE", Sort, "/views/vw111111/sorts/srt11111", "" },
    };

    [Theory]
    [MemberData(nameof(Edits))]
    public async Task An_edit_is_undone_completely(string method, string route, string path, string body)
    {
        await using var h = await SeedAsync();
        var before = await StateAsync(h);

        var edited = await SendAsync(h, method, path, body);
        Assert.False(JsonNode.DeepEquals(before, WithoutAdded(await StateAsync(h), before)), $"{method} {route} changed nothing.");
        var steps = Steps(edited["previous"]!.AsObject(), edited);
        steps.Reverse();
        var restored = await SendAsync(h, "POST", "/schema/restore", new JsonObject { ["changes"] = new JsonArray([.. steps]) }.ToJsonString());

        Assert.Empty(restored["skipped"]!.AsArray());
        var after = WithoutAdded(await StateAsync(h), before);
        Assert.True(JsonNode.DeepEquals(before, after), $"Before: {before.ToJsonString()}\nAfter: {after.ToJsonString()}");
    }

    [Fact]
    public async Task Every_route_that_changes_the_schema_is_undone_here()
    {
        await using var h = await SeedAsync();
        const string start = "/api/databases/{id}";
        var routes = h.Routes
            .Where(route => route.RoutePattern.RawText is { } text
                && (text.StartsWith(start + "/title", StringComparison.Ordinal)
                    || text.StartsWith(start + "/properties", StringComparison.Ordinal)
                    || text.StartsWith(start + "/views", StringComparison.Ordinal)))
            .Select(route => $"{route.Metadata.GetMetadata<Microsoft.AspNetCore.Routing.HttpMethodMetadata>()!.HttpMethods[0]} {route.RoutePattern.RawText![start.Length..]}")
            // Removes a property that is already deleted for good. It has no undo.
            .Where(route => route != "DELETE " + Property);

        Assert.Equal(
            routes.Order(StringComparer.Ordinal),
            Edits.Select(row => $"{row[0]} {row[1]}").Distinct().Order(StringComparer.Ordinal));
    }

    private static async Task<DatabaseHttpHarness> SeedAsync()
    {
        var h = new DatabaseHttpHarness();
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
        var row = new NewRow(new Note { NoteId = "r0", Title = "Row" }) { Values = CellValueCodec.DecodeValues(Cells) };
        var created = await h.Databases.CreateAsync(record, new Note { NoteId = "host", Title = "Page" }, [row]);
        Assert.True(created.IsSuccess, created.ErrorMessage);
        return h;
    }

    private static async Task<JsonNode> SendAsync(DatabaseHttpHarness h, string method, string path, string body = "")
    {
        using var request = new HttpRequestMessage(new HttpMethod(method), "/api/databases/db-1" + path);
        if (body.Length > 0)
            request.Content = new StringContent(body, Encoding.UTF8, "application/json");
        using var response = await h.Client.SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.IsSuccessStatusCode, $"{(int)response.StatusCode}: {text}");
        return JsonNode.Parse(text)!;
    }

    /// <summary>The stored database and the cells of its rows, without the times.</summary>
    private static async Task<JsonObject> StateAsync(DatabaseHttpHarness h)
    {
        var record = (await h.Databases.GetAsync("db-1"))!;
        var cells = new JsonObject();
        foreach (var row in await h.Databases.ListRowsAsync("db-1"))
            cells[row.NoteId] = JsonNode.Parse(CellValueCodec.EncodeValues(row.Values));
        return new JsonObject
        {
            ["title"] = record.Title,
            ["properties"] = JsonNode.Parse(DatabaseSchemaCodec.EncodeProperties(record.Properties)),
            ["views"] = JsonNode.Parse(DatabaseSchemaCodec.EncodeViews(record.Views)),
            ["cells"] = cells,
        };
    }

    /// <summary>
    /// Removes what an undo leaves behind on purpose. An added property or option stays as a deleted one with its
    /// cells so a redo can bring it back. The options of a type change stay because a cell edited later can use them.
    /// </summary>
    private static JsonObject WithoutAdded(JsonObject state, JsonObject before)
    {
        var known = List(before, "properties");
        var properties = List(state, "properties");
        foreach (var added in properties.Where(property => Find(known, Id(property)) is null && IsDeleted(property)).ToList())
        {
            properties.Remove(added);
            foreach (var (_, row) in state["cells"]!.AsObject())
                row!.AsObject().Remove(Id(added));
        }

        foreach (var property in properties)
        {
            var old = Find(known, Id(property));
            if (old is null || property!["config"] is not JsonObject config || config["options"] is not JsonArray options)
                continue;

            var hasOptions = old["config"]!["options"] is not null;
            foreach (var added in options.Where(option => Find(List(old["config"]!, "options"), Id(option)) is null && (!hasOptions || IsDeleted(option))).ToList())
                options.Remove(added);
            if (!hasOptions)
                config.Remove("options");
        }

        return state;
    }

    private static bool IsDeleted(JsonNode? item) => item!["deleted"]?.GetValue<bool>() == true;

    private static string Id(JsonNode? item) => item!["id"]!.GetValue<string>();

    private static JsonNode? Find(JsonArray list, string id) => list.FirstOrDefault(item => Id(item) == id);

    private static JsonArray List(JsonNode node, string name) => node[name] as JsonArray ?? [];

    private static List<JsonNode> Steps(JsonObject previous, JsonNode after)
    {
        var steps = new List<JsonNode>();
        if (previous["title"] is { } title)
            steps.Add(new JsonObject { ["kind"] = "title", ["expect"] = after["title"]!.DeepClone(), ["set"] = title.DeepClone() });

        foreach (var change in List(previous, "properties"))
        {
            var now = Find(List(after, "properties"), Id(change));
            steps.Add(Fields(
                new JsonObject { ["kind"] = "property", ["propertyId"] = Id(change) },
                change!["fields"]!.AsObject(),
                name => ConfigFields.Contains(name) ? now?["config"]?[name] : now?[name]));
        }

        foreach (var id in List(previous, "addedProperties"))
            steps.Add(Delete(new JsonObject { ["kind"] = "property", ["propertyId"] = id!.DeepClone() }));

        foreach (var change in List(previous, "options"))
        {
            var options = List(Find(List(after, "properties"), change!["propertyId"]!.GetValue<string>())!["config"]!, "options");
            var optionId = change["optionId"]!.GetValue<string>();
            var now = Find(options, optionId);
            var at = options.IndexOf(now);
            steps.Add(Fields(
                new JsonObject { ["kind"] = "option", ["propertyId"] = change["propertyId"]!.DeepClone(), ["optionId"] = optionId },
                change["fields"]!.AsObject(),
                name => name != "afterOptionId" ? now?[name] : at > 0 ? options[at - 1]!["id"] : null));
        }

        var retyped = List(previous, "properties").Where(change => change!["fields"]!["type"] is not null).ToDictionary(Id, change => change!["fields"]!["type"]!);
        foreach (var change in List(previous, "cells"))
        {
            steps.Add(new JsonObject
            {
                ["kind"] = "cells",
                ["propertyId"] = change!["propertyId"]!.DeepClone(),
                ["type"] = retyped[change["propertyId"]!.GetValue<string>()].DeepClone(),
                ["expect"] = change["after"]!.DeepClone(),
                ["set"] = change["before"]!.DeepClone(),
            });
        }

        foreach (var added in List(previous, "addedOptions").Where(added => !retyped.ContainsKey(added!["propertyId"]!.GetValue<string>())))
            steps.Add(Delete(new JsonObject { ["kind"] = "option", ["propertyId"] = added!["propertyId"]!.DeepClone(), ["optionId"] = added["optionId"]!.DeepClone() }));

        foreach (var change in List(previous, "views"))
        {
            var now = Find(List(after, "views"), Id(change));
            steps.Add(Fields(new JsonObject { ["kind"] = "view", ["viewId"] = Id(change) }, change!["fields"]!.AsObject(), name => now?[name]));
        }

        foreach (var removed in List(previous, "removedViews"))
            steps.Add(new JsonObject { ["kind"] = "view-insert", ["view"] = removed!["view"]!.DeepClone(), ["index"] = removed["index"]!.DeepClone() });

        foreach (var id in List(previous, "addedViews"))
        {
            var name = Find(List(after, "views"), id!.GetValue<string>())!["name"];
            steps.Add(new JsonObject { ["kind"] = "view-remove", ["viewId"] = id.DeepClone(), ["expect"] = new JsonObject { ["name"] = name?.DeepClone() } });
        }

        return steps;
    }

    private static readonly string[] ConfigFields = ["format", "decimals", "currency", "unit", "hour12", "default"];

    private static JsonObject Delete(JsonObject step)
    {
        step["expect"] = new JsonObject();
        step["set"] = new JsonObject { ["deleted"] = true };
        return step;
    }

    /// <summary>Adds what the step expects, sets and clears to put the named fields back.</summary>
    private static JsonObject Fields(JsonObject step, JsonObject before, Func<string, JsonNode?> now)
    {
        var expect = new JsonObject();
        var set = new JsonObject();
        var clear = new JsonArray();
        foreach (var (name, value) in before)
        {
            expect[name] = now(name)?.DeepClone();
            if (value is null)
                clear.Add((JsonNode)name);
            else
                set[name] = value.DeepClone();
        }

        step["expect"] = expect;
        step["set"] = set;
        if (clear.Count > 0)
            step["clear"] = clear;
        return step;
    }
}
