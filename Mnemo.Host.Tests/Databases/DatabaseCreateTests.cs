using System.Globalization;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Host.Databases;
using Mnemo.Host.Tests.Proofing;
using Mnemo.Sync.Setup;
using Xunit;

namespace Mnemo.Host.Tests.Databases;

/// <summary>
/// Creating a database. Covers a page database with its note, an inline one in an existing note, the refusals of the
/// inline placement and the gate that closes the route.
/// </summary>
public sealed class DatabaseCreateTests
{
    private const string PageBody = """{"placement":"page"}""";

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

    private static async Task<DatabaseHttpHarness> StartAsync()
    {
        var h = new DatabaseHttpHarness();
        await h.StartAsync();
        return h;
    }

    private static async Task<long> DatabaseCountAsync(DatabaseHttpHarness h)
    {
        await using var connection = new SqliteConnection($"Data Source={h.DatabasePath}");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT COUNT(*) FROM Databases";
        return Convert.ToInt64(await cmd.ExecuteScalarAsync(), CultureInfo.InvariantCulture);
    }

    [Fact]
    public async Task A_page_database_makes_its_note_view_name_property_and_one_row_and_is_live()
    {
        await using var h = await StartAsync();

        var response = await h.Client.PostAsync("/api/databases", Body("""{"placement":"page","title":"Projects"}"""));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var created = await ReadAsync(response);
        var database = created.GetProperty("database");
        var databaseId = database.GetProperty("id").GetString()!;
        var hostId = created.GetProperty("hostNoteId").GetString()!;

        Assert.Equal("page", database.GetProperty("placement").GetString());
        Assert.Equal(hostId, database.GetProperty("hostNoteId").GetString());
        Assert.Equal("Projects", database.GetProperty("title").GetString());
        Assert.True(database.GetProperty("isLive").GetBoolean());

        var properties = database.GetProperty("properties");
        Assert.Equal(1, properties.GetArrayLength());
        Assert.Equal("title", properties[0].GetProperty("id").GetString());
        Assert.Equal("title", properties[0].GetProperty("type").GetString());
        Assert.Equal(string.Empty, properties[0].GetProperty("name").GetString());

        var views = database.GetProperty("views");
        Assert.Equal(1, views.GetArrayLength());
        Assert.Equal("table", views[0].GetProperty("layout").GetString());
        Assert.Equal(string.Empty, views[0].GetProperty("name").GetString());
        Assert.Equal("title", views[0].GetProperty("visible")[0].GetString());

        var rows = created.GetProperty("rows");
        Assert.Equal(1, rows.GetArrayLength());
        var rowId = rows[0].GetProperty("noteId").GetString()!;
        Assert.Equal(string.Empty, rows[0].GetProperty("title").GetString());

        var host = await h.Notes.GetNoteAsync(hostId);
        Assert.NotNull(host);
        Assert.Equal("Projects", host.Title);
        var block = Assert.Single(host.Blocks);
        Assert.Equal(BlockType.Database, block.Type);
        Assert.Equal(databaseId, Assert.IsType<DatabasePayload>(block.Payload).DatabaseId);

        var row = await h.Notes.GetNoteAsync(rowId);
        Assert.Equal(hostId, row!.ParentNoteId);

        Assert.NotNull(await h.Databases.GetAsync(databaseId));
        Assert.True(await h.Databases.IsLiveAsync(databaseId));
        Assert.Single(await h.Databases.ListRowsAsync(databaseId));
    }

    [Fact]
    public async Task A_page_database_with_no_title_has_a_note_with_an_empty_title()
    {
        await using var h = await StartAsync();

        var created = await ReadAsync(await h.Client.PostAsync("/api/databases", Body(PageBody)));

        var host = await h.Notes.GetNoteAsync(created.GetProperty("hostNoteId").GetString()!);
        Assert.Equal(string.Empty, host!.Title);
    }

    [Fact]
    public async Task A_page_database_in_an_unknown_folder_is_refused_and_writes_nothing()
    {
        await using var h = await StartAsync();

        await AssertErrorAsync(
            await h.Client.PostAsync("/api/databases", Body("""{"placement":"page","folderId":"nope"}""")),
            HttpStatusCode.BadRequest,
            "unknown_folder");

        Assert.Empty(await h.Notes.GetAllNoteSummariesAsync());
        Assert.Equal(0, await DatabaseCountAsync(h));
    }

    [Fact]
    public async Task An_inline_database_is_not_live_and_leaves_its_host_body_alone()
    {
        await using var h = await StartAsync();
        await h.Notes.SaveNoteAsync(new Note { NoteId = "host", Title = "Page" });
        var before = await h.Notes.GetNoteAsync("host");

        var response = await h.Client.PostAsync("/api/databases", Body("""{"placement":"inline","hostNoteId":"host","title":"Tasks"}"""));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var created = await ReadAsync(response);
        var database = created.GetProperty("database");
        Assert.Equal("inline", database.GetProperty("placement").GetString());
        Assert.Equal("host", created.GetProperty("hostNoteId").GetString());
        Assert.Equal("Tasks", database.GetProperty("title").GetString());
        Assert.False(database.GetProperty("isLive").GetBoolean());
        Assert.Equal(1, database.GetProperty("properties").GetArrayLength());
        Assert.Equal(1, database.GetProperty("views").GetArrayLength());
        Assert.Equal(1, created.GetProperty("rows").GetArrayLength());

        var after = await h.Notes.GetNoteAsync("host");
        Assert.DoesNotContain(after!.Blocks ?? [], b => b.Type == BlockType.Database);
        Assert.Equal(before!.Blocks?.Count ?? 0, after.Blocks?.Count ?? 0);
        Assert.Equal(before.Title, after.Title);
        var row = await h.Notes.GetNoteAsync(created.GetProperty("rows")[0].GetProperty("noteId").GetString()!);
        Assert.Equal("host", row!.ParentNoteId);
    }

    [Theory]
    [InlineData("""{"placement":"inline","hostNoteId":"ghost"}""", HttpStatusCode.Conflict, "database_host_unavailable")]
    [InlineData("""{"placement":"inline","hostNoteId":"held"}""", HttpStatusCode.Conflict, "database_host_unavailable")]
    [InlineData("""{"placement":"inline"}""", HttpStatusCode.BadRequest, "database_host_required")]
    [InlineData("""{"placement":"inline","hostNoteId":"  "}""", HttpStatusCode.BadRequest, "database_host_required")]
    public async Task An_inline_database_needs_a_host_that_exists_and_is_not_held(string json, HttpStatusCode status, string code)
    {
        await using var h = await StartAsync();
        await h.Notes.SaveNoteAsync(new Note { NoteId = "held", Title = "Held" });
        await h.Store.CaptureNoteAsync("held", "entry-1");

        await AssertErrorAsync(await h.Client.PostAsync("/api/databases", Body(json)), status, code);

        Assert.Equal(0, await DatabaseCountAsync(h));
    }

    [Theory]
    [InlineData("""{"placement":"cell"}""")]
    [InlineData("""{}""")]
    public async Task A_placement_that_is_neither_page_nor_inline_is_refused(string json)
    {
        await using var h = await StartAsync();

        await AssertErrorAsync(await h.Client.PostAsync("/api/databases", Body(json)), HttpStatusCode.BadRequest, "database_placement_invalid");

        Assert.Equal(0, await DatabaseCountAsync(h));
    }

    [Fact]
    public async Task A_page_database_under_a_parent_takes_that_parent_and_its_folder()
    {
        await using var h = await StartAsync();
        await h.Notes.SaveNoteAsync(new Note { NoteId = "parent", Title = "Parent", FolderId = "f1" });

        var response = await h.Client.PostAsync("/api/databases", Body("""{"placement":"page","title":"Child","parentNoteId":"parent"}"""));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var host = await h.Notes.GetNoteAsync((await ReadAsync(response)).GetProperty("hostNoteId").GetString()!);
        Assert.Equal("parent", host!.ParentNoteId);
        Assert.Equal("f1", host.FolderId);
    }

    [Theory]
    [InlineData("""{"placement":"inline","hostNoteId":"parent","parentNoteId":"parent"}""", "database_parent_page_only")]
    [InlineData("""{"placement":"page","folderId":"f1","parentNoteId":"parent"}""", "database_parent_and_folder")]
    public async Task A_parent_note_is_refused_with_an_inline_placement_or_a_folder(string json, string code)
    {
        await using var h = await StartAsync();
        await h.Notes.SaveNoteAsync(new Note { NoteId = "parent", Title = "Parent" });

        await AssertErrorAsync(await h.Client.PostAsync("/api/databases", Body(json)), HttpStatusCode.BadRequest, code);

        Assert.Equal(0, await DatabaseCountAsync(h));
        Assert.Single(await h.Notes.GetAllNoteSummariesAsync());
    }

    [Theory]
    [InlineData("ghost")]
    [InlineData("held")]
    public async Task A_parent_that_is_missing_or_in_the_trash_is_an_unknown_note_and_writes_nothing(string parent)
    {
        await using var h = await StartAsync();
        await h.Notes.SaveNoteAsync(new Note { NoteId = "held", Title = "Held" });
        await h.Store.CaptureNoteAsync("held", "entry-1");
        var notesBefore = (await h.Notes.GetAllNoteSummariesAsync()).Count;

        await AssertErrorAsync(
            await h.Client.PostAsync("/api/databases", Body($$"""{"placement":"page","parentNoteId":"{{parent}}"}""")),
            HttpStatusCode.BadRequest,
            "unknown_note");

        Assert.Equal(notesBefore, (await h.Notes.GetAllNoteSummariesAsync()).Count);
        Assert.Equal(0, await DatabaseCountAsync(h));
    }

    [Fact]
    public async Task The_gate_is_closed_by_developer_mode_being_off()
    {
        await using var h = await StartAsync();
        await h.Settings.SetAsync(DatabaseCreationGate.DeveloperModeKey, false);

        await AssertErrorAsync(await h.Client.PostAsync("/api/databases", Body(PageBody)), HttpStatusCode.Forbidden, "databases_creation_off");

        Assert.Empty(await h.Notes.GetAllNoteSummariesAsync());
    }

    [Fact]
    public async Task The_gate_is_closed_by_sync_being_enabled()
    {
        await using var h = await StartAsync();
        h.SyncState.IsEnabled = true;

        await AssertErrorAsync(await h.Client.PostAsync("/api/databases", Body(PageBody)), HttpStatusCode.Forbidden, "databases_sync_on");

        Assert.Empty(await h.Notes.GetAllNoteSummariesAsync());
    }

    [Fact]
    public async Task Developer_mode_off_wins_over_sync_on()
    {
        await using var h = await StartAsync();
        await h.Settings.SetAsync(DatabaseCreationGate.DeveloperModeKey, false);
        h.SyncState.IsEnabled = true;

        await AssertErrorAsync(await h.Client.PostAsync("/api/databases", Body(PageBody)), HttpStatusCode.Forbidden, "databases_creation_off");

        Assert.Empty(await h.Notes.GetAllNoteSummariesAsync());
        Assert.Equal(0, await DatabaseCountAsync(h));
    }

    [Fact]
    public async Task The_gate_is_closed_when_developer_mode_was_never_written()
    {
        await using var h = new DatabaseHttpHarness(settings: new ProofingHttpHarness.MemorySettings());
        await h.StartAsync();

        await AssertErrorAsync(await h.Client.PostAsync("/api/databases", Body(PageBody)), HttpStatusCode.Forbidden, "databases_creation_off");

        Assert.Empty(await h.Notes.GetAllNoteSummariesAsync());
    }

    [Fact]
    public async Task The_stored_sync_flag_closes_the_gate_through_the_production_seam_while_sync_is_not_ready()
    {
        await using var h = new DatabaseHttpHarness(storedSync: true);
        await h.StartAsync();
        h.SyncStore.Save(new SyncConfig { Enabled = true });

        await AssertErrorAsync(await h.Client.PostAsync("/api/databases", Body(PageBody)), HttpStatusCode.Forbidden, "databases_sync_on");

        h.SyncStore.Save(new SyncConfig { Enabled = false });
        Assert.Equal(HttpStatusCode.OK, (await h.Client.PostAsync("/api/databases", Body(PageBody))).StatusCode);
    }

    [Fact]
    public async Task The_gate_opens_again_when_sync_is_turned_off()
    {
        await using var h = await StartAsync();
        h.SyncState.IsEnabled = true;
        Assert.Equal(HttpStatusCode.Forbidden, (await h.Client.PostAsync("/api/databases", Body(PageBody))).StatusCode);

        h.SyncState.IsEnabled = false;

        Assert.Equal(HttpStatusCode.OK, (await h.Client.PostAsync("/api/databases", Body(PageBody))).StatusCode);
    }

    [Fact]
    public async Task Existing_databases_still_read_and_edit_with_the_gate_closed()
    {
        await using var h = await StartAsync();
        var created = await ReadAsync(await h.Client.PostAsync("/api/databases", Body(PageBody)));
        var id = created.GetProperty("database").GetProperty("id").GetString();
        await h.Settings.SetAsync(DatabaseCreationGate.DeveloperModeKey, false);
        h.SyncState.IsEnabled = true;

        Assert.Equal(HttpStatusCode.OK, (await h.Client.GetAsync($"/api/databases/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await h.Client.PostAsync($"/api/databases/{id}/rows", Body("{}"))).StatusCode);
    }

    [Fact]
    public async Task Every_id_a_create_makes_is_distinct()
    {
        await using var h = await StartAsync();
        var ids = new List<string>();
        for (var i = 0; i < 2; i++)
        {
            var created = await ReadAsync(await h.Client.PostAsync("/api/databases", Body(PageBody)));
            var database = created.GetProperty("database");
            var viewId = database.GetProperty("views")[0].GetProperty("id").GetString()!;
            Assert.Equal(8, viewId.Length);
            ids.Add(database.GetProperty("id").GetString()!);
            ids.Add(created.GetProperty("hostNoteId").GetString()!);
            ids.Add(created.GetProperty("rows")[0].GetProperty("noteId").GetString()!);
            ids.Add(viewId);
        }

        Assert.Equal(ids.Count, ids.Distinct(StringComparer.Ordinal).Count());
    }
}

