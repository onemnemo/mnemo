using System.Net;
using System.Text;
using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Databases.Model;

namespace Mnemo.Host.Tests.Databases;

/// <summary>What the tests of the database routes share. A seeded harness and reading an answer.</summary>
internal static class DatabaseHttp
{
    /// <summary>A started harness with database <c>db-1</c> on the page <c>host</c>. It has one row, <c>r0</c>, unless <paramref name="rows"/> are given.</summary>
    public static async Task<DatabaseHttpHarness> StartWithDatabaseAsync(
        string properties,
        string views,
        IReadOnlyList<NewRow>? rows = null,
        string placement = DatabaseNames.PlacementPage,
        string title = "",
        string hostTitle = "Tasks page",
        bool realTrash = false)
    {
        var h = new DatabaseHttpHarness(realTrash: realTrash);
        await h.StartAsync();
        var record = new DatabaseRecord(
            "db-1",
            "host",
            placement,
            title,
            DatabaseSchemaCodec.DecodeProperties(properties),
            DatabaseSchemaCodec.DecodeViews(views),
            default,
            default);
        var host = new Note { NoteId = "host", Title = hostTitle, Blocks = [DatabaseBlock("db-1")] };
        var created = await h.Databases.CreateAsync(record, host, rows ?? [new NewRow(new Note { NoteId = "r0", Title = string.Empty })]);
        Assert.True(created.IsSuccess, created.ErrorMessage);
        return h;
    }

    public static Block DatabaseBlock(string id) => new()
    {
        Type = BlockType.Database,
        Payload = new DatabasePayload(id),
        Spans = [InlineSpan.Plain(string.Empty)],
    };

    public static StringContent Body(string json) => new(json, Encoding.UTF8, "application/json");

    public static async Task<JsonElement> ReadAsync(HttpResponseMessage response, HttpStatusCode expected = HttpStatusCode.OK)
    {
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expected, $"{(int)response.StatusCode}: {text}");
        using var document = JsonDocument.Parse(text);
        return document.RootElement.Clone();
    }

    /// <param name="mention">Text the message has to contain.</param>
    public static async Task AssertErrorAsync(HttpResponseMessage response, HttpStatusCode status, string code, string? mention = null)
    {
        var body = await ReadAsync(response, status);
        Assert.Equal(code, body.GetProperty("error").GetString());
        if (mention is not null)
            Assert.Contains(mention, body.GetProperty("message").GetString());
    }

    public static JsonElement Prop(JsonElement database, string id) => ById(database, "properties", id);

    public static JsonElement View(JsonElement database, string id) => ById(database, "views", id);

    private static JsonElement ById(JsonElement database, string list, string id) =>
        database.GetProperty(list).EnumerateArray().First(item => item.GetProperty("id").GetString() == id);
}
