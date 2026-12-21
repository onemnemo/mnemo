using System.Net;
using System.Reflection;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Xunit;

namespace Mnemo.Host.Tests.Databases;

/// <summary>
/// <c>databaseId</c> on <c>GET /api/notes</c> and the list of databases at <c>GET /api/databases</c>,
/// over a real store.
/// </summary>
public sealed class DatabaseListTests
{
    private const string Properties = """[{"id":"title","name":"Name","type":"title","config":{}}]""";
    private const string Views = """[{"id":"p8w2n5qr","name":"Table","layout":"table","order":"i","filters":[],"sorts":[],"group":null,"visible":["title"],"widths":{},"openIn":"peek","ownerBlockId":null}]""";

    private static Block DatabaseBlock(string id) => new()
    {
        Type = BlockType.Database,
        Payload = new DatabasePayload(id),
        Spans = [InlineSpan.Plain(string.Empty)],
    };

    private static DatabaseRecord Record(string id, string host, string placement, string title) => new(
        id,
        host,
        placement,
        title,
        DatabaseSchemaCodec.DecodeProperties(Properties),
        DatabaseSchemaCodec.DecodeViews(Views),
        default,
        default);

    private static async Task<JsonElement> ReadAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return document.RootElement.Clone();
    }

    private static async Task SeedAsync(DatabaseHttpHarness h)
    {
        await h.Notes.SaveNoteAsync(new Note { NoteId = "plain", Title = "Plain" });
        var created = await h.Databases.CreateAsync(
            Record("db-1", "host", DatabaseNames.PlacementPage, string.Empty),
            new Note { NoteId = "host", Title = "Tasks page", Blocks = [DatabaseBlock("db-1")] },
            [new NewRow(new Note { NoteId = "r0", Title = string.Empty }), new NewRow(new Note { NoteId = "r1", Title = string.Empty })]);
        Assert.True(created.IsSuccess, created.ErrorMessage);
    }

    [Fact]
    public async Task The_note_list_names_the_database_of_a_row_note_and_leaves_the_field_out_elsewhere()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();
        await SeedAsync(h);

        var notes = await ReadAsync(await h.Client.GetAsync("/api/notes"));

        var byId = notes.EnumerateArray().ToDictionary(n => n.GetProperty("id").GetString()!);
        Assert.Equal("db-1", byId["r0"].GetProperty("databaseId").GetString());
        Assert.Equal("db-1", byId["r1"].GetProperty("databaseId").GetString());
        Assert.False(byId["host"].TryGetProperty("databaseId", out _));
        Assert.False(byId["plain"].TryGetProperty("databaseId", out _));
        Assert.Equal("db-1", (await ReadAsync(await h.Client.GetAsync("/api/notes/r0"))).GetProperty("databaseId").GetString());
        Assert.False((await ReadAsync(await h.Client.GetAsync("/api/notes/plain"))).TryGetProperty("databaseId", out _));
    }

    [Fact]
    public async Task The_page_of_a_database_names_it_until_its_block_is_gone_and_an_inline_host_does_not()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();
        await SeedAsync(h);
        await h.Notes.SaveNoteAsync(new Note { NoteId = "inline-host", Title = "Inline host", Blocks = [DatabaseBlock("db-inline")] });
        Assert.True((await h.Databases.CreateAsync(Record("db-inline", "inline-host", DatabaseNames.PlacementInline, "Inline name"), null, [])).IsSuccess);

        async Task<string?> PageIdAsync(string id)
        {
            var listed = (await ReadAsync(await h.Client.GetAsync("/api/notes"))).EnumerateArray().Single(n => n.GetProperty("id").GetString() == id);
            var read = await ReadAsync(await h.Client.GetAsync($"/api/notes/{id}"));
            var inList = listed.TryGetProperty("pageDatabaseId", out var a) ? a.GetString() : null;
            Assert.Equal(inList, read.TryGetProperty("pageDatabaseId", out var b) ? b.GetString() : null);
            return inList;
        }

        Assert.Equal("db-1", await PageIdAsync("host"));
        foreach (var other in new[] { "inline-host", "r0", "plain" })
            Assert.Null(await PageIdAsync(other));

        var host = (await h.Notes.GetNoteAsync("host"))!;
        host.Blocks = [];
        Assert.True((await h.Notes.SaveNoteAsync(host)).IsSuccess);
        Assert.Null(await PageIdAsync("host"));
    }

    [Fact]
    public async Task A_database_store_that_throws_on_read_still_gives_the_full_list_and_logs_a_warning()
    {
        var store = DispatchProxy.Create<IDatabaseStore, ThrowingStore>();
        await using var h = new DatabaseHttpHarness(databases: store);
        await h.StartAsync();
        await h.Notes.SaveNoteAsync(new Note { NoteId = "a", Title = "Secret title" });
        await h.Notes.SaveNoteAsync(new Note { NoteId = "b", Title = "B" });

        var notes = await ReadAsync(await h.Client.GetAsync("/api/notes"));

        Assert.Equal(2, notes.GetArrayLength());
        Assert.All(notes.EnumerateArray(), n => Assert.False(n.TryGetProperty("databaseId", out _)));
        var warning = Assert.Single(h.Logger.Warnings);
        Assert.DoesNotContain("Secret title", warning);
        Assert.Equal("Secret title", (await ReadAsync(await h.Client.GetAsync("/api/notes/a"))).GetProperty("title").GetString());
    }

    [Fact]
    public async Task A_store_that_never_initialized_does_not_block_the_list()
    {
        await using var h = new DatabaseHttpHarness(initialize: false);
        await h.StartAsync();
        await h.Notes.SaveNoteAsync(new Note { NoteId = "a", Title = "A" });

        var notes = await ReadAsync(await h.Client.GetAsync("/api/notes"));

        Assert.Single(notes.EnumerateArray());
        Assert.False(notes[0].TryGetProperty("databaseId", out _));
        Assert.Single(h.Logger.Warnings);
        Assert.False(await DatabaseRowsTableExistsAsync(h.DatabasePath));
    }

    private static async Task<bool> DatabaseRowsTableExistsAsync(string path)
    {
        await using var connection = new SqliteConnection($"Data Source={path};Pooling=False");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'DatabaseRows'";
        return Convert.ToInt32(await cmd.ExecuteScalarAsync()) > 0;
    }

    [Fact]
    public async Task The_database_list_gives_inline_and_page_titles_and_orders_newest_first()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();
        await h.Notes.SaveNoteAsync(new Note { NoteId = "inline-host", Title = "Inline host", Blocks = [DatabaseBlock("db-inline")] });
        var inline = await h.Databases.CreateAsync(Record("db-inline", "inline-host", DatabaseNames.PlacementInline, "Inline name"), null, []);
        Assert.True(inline.IsSuccess, inline.ErrorMessage);
        await SeedAsync(h);
        await Task.Delay(20);
        var newest = await h.Databases.UpdateAsync("db-inline", d => d with { Title = "Inline renamed" });
        Assert.NotNull(newest);

        var list = await ReadAsync(await h.Client.GetAsync("/api/databases"));

        Assert.Equal(["db-inline", "db-1"], list.EnumerateArray().Select(d => d.GetProperty("id").GetString()));
        Assert.Equal("Inline renamed", list[0].GetProperty("title").GetString());
        Assert.Equal("inline", list[0].GetProperty("placement").GetString());
        Assert.Equal("inline-host", list[0].GetProperty("hostNoteId").GetString());
        Assert.Equal("Tasks page", list[1].GetProperty("title").GetString());
        Assert.Equal("page", list[1].GetProperty("placement").GetString());
        Assert.True(list[0].GetProperty("isLive").GetBoolean());
        Assert.True(list[1].GetProperty("isLive").GetBoolean());
        Assert.True(list[0].TryGetProperty("updatedAt", out _));
        Assert.False(list[0].TryGetProperty("properties", out _));
    }

    [Fact]
    public async Task The_database_list_says_a_database_is_not_live_once_its_host_is_trashed()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();
        await SeedAsync(h);
        await h.Store.CaptureNoteAsync("host", "entry-1");

        var list = await ReadAsync(await h.Client.GetAsync("/api/databases"));

        Assert.False(list[0].GetProperty("isLive").GetBoolean());
    }

    [Fact]
    public async Task The_database_list_is_empty_when_there_are_no_databases()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();

        var list = await ReadAsync(await h.Client.GetAsync("/api/databases"));

        Assert.Equal(0, list.GetArrayLength());
    }

    [Fact]
    public async Task The_database_list_is_closed_until_the_notes_migrate()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync(migrated: false);

        var response = await h.Client.GetAsync("/api/databases");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
    }

    /// <summary>A store whose every member throws, to prove a note list never depends on it.</summary>
    public class ThrowingStore : DispatchProxy
    {
        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args)
        {
            if (targetMethod!.Name.StartsWith("add_", StringComparison.Ordinal) || targetMethod.Name.StartsWith("remove_", StringComparison.Ordinal))
                return null;
            throw new InvalidOperationException("The database store is broken.");
        }
    }
}
