using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Databases.Model;
using Xunit;

namespace Mnemo.Host.Tests.Databases;

/// <summary>The routes that read and write the row order of one view, and that a caller naming no view still gets the shared order.</summary>
[Collection("Database id candidate source")]
public sealed class DatabaseRowOrderEndpointTests
{
    private const string Properties = """[{"id":"title","name":"Name","type":"title","config":{}}]""";
    private const string Views = """[{"id":"viewaaaa","name":"Table","layout":"table","order":"a"},{"id":"viewbbbb","name":"Board","layout":"board","order":"b"}]""";

    private static async Task<DatabaseHttpHarness> SeedAsync()
    {
        var h = new DatabaseHttpHarness();
        await h.StartAsync();
        var host = new Note
        {
            NoteId = "host",
            Title = "Page",
            Blocks = [new Block { Type = BlockType.Database, Payload = new DatabasePayload("db-1"), Spans = [InlineSpan.Plain(string.Empty)] }],
        };
        var record = new DatabaseRecord(
            "db-1", "host", DatabaseNames.PlacementPage, string.Empty, DatabaseSchemaCodec.DecodeProperties(Properties), DatabaseSchemaCodec.DecodeViews(Views), default, default);
        var created = await h.Databases.CreateAsync(record, host, [.. Enumerable.Range(0, 3).Select(i => new NewRow(new Note { NoteId = $"r{i}", Title = $"Row {i}" }))]);
        Assert.True(created.IsSuccess, created.ErrorMessage);
        return h;
    }

    private static async Task<JsonElement> SendAsync(DatabaseHttpHarness h, HttpMethod method, string path, string json = "{}", HttpStatusCode expected = HttpStatusCode.OK)
    {
        using var request = new HttpRequestMessage(method, "/api/databases/db-1" + path);
        if (method != HttpMethod.Get)
            request.Content = new StringContent(json, Encoding.UTF8, "application/json");
        var response = await h.Client.SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expected, $"{(int)response.StatusCode}: {text}");
        using var document = JsonDocument.Parse(text);
        return document.RootElement.Clone();
    }

    private static Task<JsonElement> PutAsync(DatabaseHttpHarness h, string path, string json) => SendAsync(h, HttpMethod.Put, path, json);

    private static async Task AssertRefusedAsync(DatabaseHttpHarness h, HttpMethod method, string path, string json, HttpStatusCode status, string code) =>
        Assert.Equal(code, (await SendAsync(h, method, path, json, status)).GetProperty("error").GetString());

    private static async Task<List<string>> OrderAsync(DatabaseHttpHarness h, string viewId) =>
        [.. (await h.Databases.ListRowsAsync("db-1")).OrderBy(row => row.KeyIn(viewId), StringComparer.Ordinal).Select(row => row.NoteId)];

    [Fact]
    public async Task A_move_with_a_view_changes_that_view_and_answers_the_row_and_the_place_it_had()
    {
        await using var h = await SeedAsync();

        var first = await PutAsync(h, "/rows/r2/position", """{"beforeRowId":"r0","viewId":"viewbbbb"}""");
        var second = await PutAsync(h, "/rows/r2/position", """{"afterRowId":"r0","viewId":"viewbbbb"}""");

        Assert.Equal(JsonValueKind.Null, first.GetProperty("previousKey").ValueKind);
        var key = first.GetProperty("row").GetProperty("orders").GetProperty("viewbbbb").GetString();
        Assert.Equal(key, second.GetProperty("previousKey").GetString());
        Assert.Equal(["r0", "r2", "r1"], await OrderAsync(h, "viewbbbb"));
        Assert.Equal(["r0", "r1", "r2"], await OrderAsync(h, "viewaaaa"));
    }

    [Fact]
    public async Task A_move_without_a_view_answers_the_row_and_moves_it_everywhere()
    {
        await using var h = await SeedAsync();

        var row = await PutAsync(h, "/rows/r2/position", """{"beforeRowId":"r0"}""");

        Assert.Equal("r2", row.GetProperty("noteId").GetString());
        Assert.False(row.TryGetProperty("orders", out _));
        Assert.Equal(["r2", "r0", "r1"], await OrderAsync(h, "viewaaaa"));
        Assert.Equal(["r2", "r0", "r1"], await OrderAsync(h, "viewbbbb"));
    }

    [Fact]
    public async Task A_place_is_put_back_only_while_the_row_is_where_the_caller_expects()
    {
        await using var h = await SeedAsync();
        var moved = await PutAsync(h, "/rows/r2/position", """{"beforeRowId":"r0","viewId":"viewaaaa"}""");
        var key = moved.GetProperty("row").GetProperty("orders").GetProperty("viewaaaa").GetString();

        var undone = await PutAsync(h, "/rows/r2/position/restore", $$"""{"viewId":"viewaaaa","expect":"{{key}}","set":null}""");
        Assert.Equal(key, undone.GetProperty("previousKey").GetString());
        Assert.Equal(["r0", "r1", "r2"], await OrderAsync(h, "viewaaaa"));

        const string Restore = "/rows/r2/position/restore";
        await AssertRefusedAsync(h, HttpMethod.Put, Restore, $$"""{"viewId":"viewaaaa","expect":"{{key}}","set":null}""", HttpStatusCode.Conflict, "database_row_moved");
        await AssertRefusedAsync(h, HttpMethod.Put, Restore, """{"viewId":"viewaaaa","set":"BAD"}""", HttpStatusCode.BadRequest, "database_position_invalid");
        await AssertRefusedAsync(h, HttpMethod.Put, Restore, """{"set":"k"}""", HttpStatusCode.BadRequest, "invalid_request");
        await AssertRefusedAsync(h, HttpMethod.Put, Restore, """{"viewId":"nope","set":"k"}""", HttpStatusCode.NotFound, "unknown_view");
        await AssertRefusedAsync(h, HttpMethod.Put, "/rows/ghost/position/restore", """{"viewId":"viewaaaa","set":"k"}""", HttpStatusCode.NotFound, "unknown_row");
        await AssertRefusedAsync(h, HttpMethod.Put, "/rows/r0/position", """{"viewId":"nope"}""", HttpStatusCode.NotFound, "unknown_view");

        await PutAsync(h, Restore, $$"""{"viewId":"viewaaaa","expect":null,"set":"{{key}}"}""");
        Assert.Equal(["r2", "r0", "r1"], await OrderAsync(h, "viewaaaa"));
    }

    [Fact]
    public async Task New_and_pasted_rows_take_a_place_in_the_named_view()
    {
        await using var h = await SeedAsync();

        var made = (await SendAsync(h, HttpMethod.Post, "/rows", """{"afterRowId":"r0","viewId":"viewbbbb"}""")).GetProperty("noteId").GetString()!;
        var batch = await SendAsync(h, HttpMethod.Post, "/cells/batch", """{"newRows":{"afterRowId":"r0","viewId":"viewaaaa","rows":[{"title":"P"}]}}""");
        var pasted = batch.GetProperty("created")[0].GetString()!;

        Assert.Equal(["r0", made, "r1", "r2", pasted], await OrderAsync(h, "viewbbbb"));
        Assert.Equal(["r0", pasted, "r1", "r2", made], await OrderAsync(h, "viewaaaa"));
        await AssertRefusedAsync(h, HttpMethod.Post, "/rows", """{"viewId":"nope"}""", HttpStatusCode.NotFound, "unknown_view");
        await AssertRefusedAsync(h, HttpMethod.Post, "/cells/batch", """{"newRows":{"viewId":"nope","rows":[{"title":"P"}]}}""", HttpStatusCode.NotFound, "unknown_view");
    }

    [Fact]
    public async Task A_duplicated_view_and_a_new_one_told_to_start_with_the_order_of_another()
    {
        await using var h = await SeedAsync();
        await PutAsync(h, "/rows/r2/position", """{"beforeRowId":"r0","viewId":"viewbbbb"}""");

        static string Added(JsonElement database) =>
            database.GetProperty("views").EnumerateArray().Select(view => view.GetProperty("id").GetString()!).Last();
        var copy = Added(await SendAsync(h, HttpMethod.Post, "/views/viewbbbb/duplicate"));
        var follows = Added(await SendAsync(h, HttpMethod.Post, "/views", """{"name":"A","layout":"table","orderFromViewId":"viewbbbb"}"""));
        var plain = Added(await SendAsync(h, HttpMethod.Post, "/views", """{"name":"B","layout":"table"}"""));

        Assert.Equal(4, new[] { "viewbbbb", copy, follows, plain }.Distinct().Count());
        Assert.Equal(["r2", "r0", "r1"], await OrderAsync(h, copy));
        Assert.Equal(["r2", "r0", "r1"], await OrderAsync(h, follows));
        Assert.Equal(["r0", "r1", "r2"], await OrderAsync(h, plain));
        await AssertRefusedAsync(h, HttpMethod.Post, "/views", """{"name":"C","layout":"table","orderFromViewId":"nope"}""", HttpStatusCode.NotFound, "unknown_view");
    }

    [Fact]
    public async Task The_first_rows_are_those_of_the_first_view()
    {
        await using var h = await SeedAsync();
        await PutAsync(h, "/rows/r2/position", """{"beforeRowId":"r0","viewId":"viewaaaa"}""");
        await PutAsync(h, "/rows/r0/position", """{"viewId":"viewbbbb"}""");

        var rows = await SendAsync(h, HttpMethod.Get, "/rows?limit=2");

        Assert.Equal(["r2", "r0"], rows.EnumerateArray().Select(row => row.GetProperty("noteId").GetString()));
    }
}
