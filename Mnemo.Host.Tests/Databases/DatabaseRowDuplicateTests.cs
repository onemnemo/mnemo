using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Databases.Model;
using Xunit;

namespace Mnemo.Host.Tests.Databases;

/// <summary>
/// <c>POST /api/databases/{id}/rows/{noteId}/duplicate</c> over a real store and trash: the copy's note and
/// cells, its place right after the source, and each refusal.
/// </summary>
public sealed class DatabaseRowDuplicateTests
{
    private const string Properties = """[{"id":"title","name":"Name","type":"title","config":{}},{"id":"txt11111","name":"Notes","type":"text","config":{}}]""";
    private const string Views = """[{"id":"p8w2n5qr","name":"Table","layout":"table","order":"i","filters":[],"sorts":[],"group":null,"visible":["title"],"widths":{},"openIn":"peek","ownerBlockId":null}]""";

    private static async Task<DatabaseHttpHarness> SeedAsync()
    {
        var h = new DatabaseHttpHarness(realTrash: true);
        await h.StartAsync();
        var host = new Note
        {
            NoteId = "host",
            Title = "Page",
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
        var rows = new List<NewRow>
        {
            new(
                new Note
                {
                    NoteId = "r0",
                    Title = "First",
                    Emoji = "x",
                    IsFavorite = true,
                    Tags = ["a", "b"],
                    Blocks = [new Block { Type = BlockType.Text, Spans = [InlineSpan.Plain("body one")] }, new Block { Type = BlockType.Text, Spans = [InlineSpan.Plain("body two")] }],
                },
                new Dictionary<string, CellValue> { ["txt11111"] = new TextCell("text", "cell") }),
            new(new Note { NoteId = "r1", Title = "Second" }),
        };
        var created = await h.Databases.CreateAsync(record, host, rows);
        Assert.True(created.IsSuccess, created.ErrorMessage);
        return h;
    }

    private static Task<HttpResponseMessage> DuplicateAsync(DatabaseHttpHarness h, string noteId, string databaseId = "db-1") =>
        h.Client.PostAsync($"/api/databases/{databaseId}/rows/{noteId}/duplicate", new StringContent(string.Empty, Encoding.UTF8, "application/json"));

    private static async Task<JsonElement> ReadAsync(HttpResponseMessage response, HttpStatusCode expected = HttpStatusCode.OK)
    {
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expected, $"{(int)response.StatusCode}: {text}");
        using var document = JsonDocument.Parse(text);
        return document.RootElement.Clone();
    }

    private static async Task AssertErrorAsync(HttpResponseMessage response, HttpStatusCode status, string code) =>
        Assert.Equal(code, (await ReadAsync(response, status)).GetProperty("error").GetString());

    [Fact]
    public async Task A_copy_has_the_title_emoji_body_and_cells_and_sits_right_after_the_source()
    {
        await using var h = await SeedAsync();

        var copy = await ReadAsync(await DuplicateAsync(h, "r0"));

        var id = copy.GetProperty("noteId").GetString()!;
        Assert.NotEqual("r0", id);
        Assert.Equal("First", copy.GetProperty("title").GetString());
        Assert.Equal("x", copy.GetProperty("emoji").GetString());
        Assert.False(copy.GetProperty("held").GetBoolean());
        Assert.Equal("cell", copy.GetProperty("values").GetProperty("txt11111").GetProperty("v").GetString());

        var note = (await h.Notes.GetNoteAsync(id))!;
        var source = (await h.Notes.GetNoteAsync("r0"))!;
        Assert.Equal("First", note.Title);
        Assert.Equal("x", note.Emoji);
        Assert.Equal(["a", "b"], note.Tags);
        Assert.False(note.IsFavorite);
        Assert.Equal("host", note.ParentNoteId);
        Assert.NotEqual(source.Sid, note.Sid);
        Assert.Equal(1, note.Ver);
        Assert.Equal(["body one", "body two"], note.Blocks!.Select(b => string.Concat(b.Spans.OfType<TextSpan>().Select(s => s.Text))));
        Assert.NotSame(source.Blocks![0], note.Blocks![0]);
        Assert.True(source.IsFavorite);

        var order = (await h.Databases.ListRowsAsync("db-1")).Select(r => r.NoteId).ToArray();
        Assert.Equal(["r0", id, "r1"], order);
    }

    [Fact]
    public async Task Duplicating_the_last_row_puts_the_copy_at_the_end_and_the_source_stays_as_it_was()
    {
        await using var h = await SeedAsync();
        var before = (await h.Databases.GetRowAsync("r1"))!;

        var copy = await ReadAsync(await DuplicateAsync(h, "r1"));

        var order = (await h.Databases.ListRowsAsync("db-1")).Select(r => r.NoteId).ToArray();
        Assert.Equal(["r0", "r1", copy.GetProperty("noteId").GetString()], order);
        var after = (await h.Databases.GetRowAsync("r1"))!;
        Assert.Equal((before.SortKey, before.UpdatedAt, before.Title), (after.SortKey, after.UpdatedAt, after.Title));
    }

    [Fact]
    public async Task A_copy_raises_one_committed_notice()
    {
        await using var h = await SeedAsync();
        var notices = 0;
        h.Databases.Committed += (_, _) => notices++;

        await ReadAsync(await DuplicateAsync(h, "r0"));

        Assert.Equal(1, notices);
    }

    [Fact]
    public async Task A_held_source_a_missing_row_and_a_missing_database_are_refused_and_change_nothing()
    {
        await using var h = await SeedAsync();
        var trashed = await h.Client.PostAsync(
            "/api/databases/db-1/rows/trash",
            new StringContent("""{"noteIds":["r1"]}""", Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.OK, trashed.StatusCode);
        var notes = (await h.Notes.GetAllNotesAsync()).Count();

        await AssertErrorAsync(await DuplicateAsync(h, "r1"), HttpStatusCode.Conflict, "database_row_held");
        await AssertErrorAsync(await DuplicateAsync(h, "ghost"), HttpStatusCode.NotFound, "unknown_row");
        await AssertErrorAsync(await DuplicateAsync(h, "host"), HttpStatusCode.NotFound, "unknown_row");
        await AssertErrorAsync(await DuplicateAsync(h, "r0", "nope"), HttpStatusCode.NotFound, "unknown_database");

        Assert.Equal(notes, (await h.Notes.GetAllNotesAsync()).Count());
        Assert.Equal(["r0"], (await h.Databases.ListRowsAsync("db-1")).Select(r => r.NoteId).ToArray());
    }

    [Fact]
    public async Task A_raw_cell_on_the_source_is_left_out_of_the_copy_and_the_source_is_unchanged()
    {
        await using var h = await SeedAsync();
        const string stored = """{"txt11111":{"t":"text","v":"cell"},"fut11111":{"t":"future","v":1}}""";
        await using (var conn = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={h.DatabasePath};Pooling=False"))
        {
            await conn.OpenAsync();
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "UPDATE DatabaseRows SET ValuesJson = $v WHERE NoteId = 'r0'";
            cmd.Parameters.AddWithValue("$v", stored);
            Assert.Equal(1, await cmd.ExecuteNonQueryAsync());
        }

        var copy = await ReadAsync(await DuplicateAsync(h, "r0"));

        var values = copy.GetProperty("values");
        Assert.True(values.TryGetProperty("txt11111", out _));
        Assert.False(values.TryGetProperty("fut11111", out _));
        Assert.IsType<RawCell>((await h.Databases.GetRowAsync("r0"))!.Values["fut11111"]);
    }
}
