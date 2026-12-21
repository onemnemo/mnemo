using System.Diagnostics;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Xunit.Abstractions;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>Copies of databases, rows and notes: the copy has its own rows and the source keeps its own.</summary>
public sealed class DatabaseCopyTests(ITestOutputHelper output)
{
    private const string Status = "k3m9x2ab";

    private static Block DatabaseBlock(string id) => new()
    {
        Type = BlockType.Database,
        Payload = new DatabasePayload(id),
        Spans = [InlineSpan.Plain(string.Empty)],
    };

    private static Block Text(string text) => new() { Type = BlockType.Text, Spans = [InlineSpan.Plain(text)] };

    private static NewRow Row(string id, string title, string? status = null, params Block[] blocks)
    {
        var note = NewNote(id, title);
        note.Blocks = [.. blocks];
        return new NewRow(note, status is null ? null : new Dictionary<string, CellValue> { [Status] = new OptionCell("status", status) });
    }

    private static async Task SeedAsync(NoteStoreKit kit, string hostId, string databaseId, params NewRow[] rows)
    {
        var host = NewNote(hostId, "Page");
        host.Blocks = [Text("Before"), DatabaseBlock(databaseId)];
        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", databaseId) with { Placement = DatabaseNames.PlacementInline }, host, rows);
        Assert.True(created.IsSuccess, created.ErrorMessage);
    }

    private static string DatabaseIn(Note note) =>
        Assert.Single(note.Blocks!.Select(block => block.Payload).OfType<DatabasePayload>()).DatabaseId;

    private static async Task<Note> NoteAsync(NoteStoreKit kit, string id) =>
        await kit.Notes.ReadSharedAsync(async (conn, ct) =>
        {
            await using var tx = (Microsoft.Data.Sqlite.SqliteTransaction)await conn.BeginTransactionAsync(ct);
            return await NoteCommitStore.ReadNoteAsync(conn, tx, id, ct);
        }) ?? throw new InvalidOperationException($"note {id} is missing");

    [Fact]
    public async Task A_copy_has_the_same_views_and_its_own_rows_with_their_cells_text_and_order()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", Row("r0", "First", "opt11111", Text("body")), Row("r1", "Second"), Row("r2", "Third"));

        var result = await kit.Databases.CopyAsync("db-1", "host");

        Assert.True(result.IsSuccess, result.ErrorMessage);
        var source = await kit.Databases.GetAsync("db-1");
        var copy = await kit.Databases.GetAsync(result.Value!);
        Assert.NotEqual("db-1", copy!.Id);
        Assert.Equal("Tasks", copy.Title);
        Assert.Equal(DatabaseSchemaCodec.EncodeProperties(source!.Properties), DatabaseSchemaCodec.EncodeProperties(copy.Properties));
        Assert.Equal(DatabaseSchemaCodec.EncodeViews(source.Views), DatabaseSchemaCodec.EncodeViews(copy.Views));

        var rows = await kit.Databases.ListRowsAsync(copy.Id);
        Assert.Equal(["First", "Second", "Third"], rows.Select(row => row.Title));
        Assert.Equal(new OptionCell("status", "opt11111"), rows[0].Values[Status]);
        Assert.Empty(rows.Select(row => row.NoteId).Intersect(["r0", "r1", "r2"]));
        Assert.Equal("body", Assert.Single((await NoteAsync(kit, rows[0].NoteId)).Blocks!).Spans[0] is TextSpan text ? text.Text : null);
        Assert.Equal(["r0", "r1", "r2"], (await kit.Databases.ListRowsAsync("db-1")).Select(row => row.NoteId));
    }

    [Fact]
    public async Task A_copy_is_live_once_its_block_is_in_the_note_and_changing_it_leaves_the_source_alone()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", Row("r0", "First", "opt11111"));
        var copyId = (await kit.Databases.CopyAsync("db-1", "host")).Value!;
        var host = await NoteAsync(kit, "host");

        await kit.Notes.CommitAsync("host", [Text("Before"), DatabaseBlock("db-1"), DatabaseBlock(copyId)], host.Ver, "c1");
        Assert.True(await kit.Databases.IsLiveAsync(copyId));
        var row = Assert.Single(await kit.Databases.ListRowsAsync(copyId));
        await kit.Databases.UpdateRowAsync(row.NoteId, current => current with { Values = new Dictionary<string, CellValue>() });

        Assert.Empty((await kit.Databases.GetRowAsync(row.NoteId))!.Values);
        Assert.Single((await kit.Databases.GetRowAsync("r0"))!.Values);
    }

    [Fact]
    public async Task A_copy_of_a_page_database_is_inline_and_takes_the_name_of_the_page()
    {
        await using var kit = new NoteStoreKit();
        var host = NewNote("host", "Reading list");
        host.Blocks = [DatabaseBlock("db-1")];
        await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1", string.Empty), host, NewRows(1));
        await kit.Notes.PutAsync(NewNote("other"));

        var copy = await kit.Databases.GetAsync((await kit.Databases.CopyAsync("db-1", "other")).Value!);

        Assert.Equal(DatabaseNames.PlacementInline, copy!.Placement);
        Assert.Equal("Reading list", copy.Title);
        Assert.Equal("other", copy.HostNoteId);
    }

    [Fact]
    public async Task A_row_in_the_trash_is_not_copied()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", Row("r0", "First"), Row("r1", "Second"));
        await kit.Notes.CaptureNoteAsync("r0", "entry");

        var copyId = (await kit.Databases.CopyAsync("db-1", "host")).Value!;

        Assert.Equal(["Second"], (await kit.Databases.ListRowsAsync(copyId)).Select(row => row.Title));
    }

    [Fact]
    public async Task A_database_inside_a_row_is_copied_with_it()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", Row("r0", "First"));
        var inner = await kit.Databases.CreateAsync(
            NewDatabase("ignored", "db-inner"),
            new Note { NoteId = "temp", Title = "Temp", Blocks = [DatabaseBlock("db-inner")] },
            NewRows(2, "inner"));
        Assert.True(inner.IsSuccess, inner.ErrorMessage);
        await kit.Notes.CommitAsync("temp", [], (await NoteAsync(kit, "temp")).Ver, "c1");
        await kit.Notes.CommitAsync("r0", [DatabaseBlock("db-inner")], (await NoteAsync(kit, "r0")).Ver, "c2");
        Assert.Equal("r0", (await kit.Databases.GetAsync("db-inner"))!.HostNoteId);

        var copyId = (await kit.Databases.CopyAsync("db-1", "host")).Value!;

        var row = Assert.Single(await kit.Databases.ListRowsAsync(copyId));
        var innerCopy = DatabaseIn(await NoteAsync(kit, row.NoteId));
        Assert.NotEqual("db-inner", innerCopy);
        Assert.Equal(row.NoteId, (await kit.Databases.GetAsync(innerCopy))!.HostNoteId);
        Assert.True(await kit.Databases.IsLiveAsync(innerCopy));
        Assert.Equal(2, (await kit.Databases.ListRowsAsync(innerCopy)).Count);
        Assert.Equal(2, (await kit.Databases.ListRowsAsync("db-inner")).Count);
    }

    [Fact]
    public async Task A_copied_row_sits_after_its_source_and_has_its_own_copy_of_a_database_in_it()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", Row("r0", "First"), Row("r1", "Second"));
        await kit.Databases.CreateAsync(NewDatabase("ignored", "db-inner"), new Note { NoteId = "temp", Title = "Temp", Blocks = [DatabaseBlock("db-inner")] }, NewRows(2, "inner"));
        await kit.Notes.CommitAsync("temp", [], (await NoteAsync(kit, "temp")).Ver, "c1");
        await kit.Notes.CommitAsync("r0", [DatabaseBlock("db-inner")], (await NoteAsync(kit, "r0")).Ver, "c2");

        var made = await kit.Databases.CopyRowAsync("db-1", "r0");

        Assert.True(made.IsSuccess, made.ErrorMessage);
        Assert.Equal(["r0", made.Value!.NoteId, "r1"], (await kit.Databases.ListRowsAsync("db-1")).Select(row => row.NoteId));
        var innerCopy = DatabaseIn(await NoteAsync(kit, made.Value.NoteId));
        Assert.NotEqual("db-inner", innerCopy);
        Assert.Equal(2, (await kit.Databases.ListRowsAsync(innerCopy)).Count);
    }

    [Fact]
    public async Task A_copied_page_has_its_own_database_and_its_own_title()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", Row("r0", "First"));

        var copy = await kit.Databases.CopyNoteAsync("host", "Page copy", 7);

        var stored = await NoteAsync(kit, copy!.NoteId);
        Assert.Equal("Page copy", stored.Title);
        Assert.Equal(7, stored.Order);
        var database = await kit.Databases.GetAsync(DatabaseIn(stored));
        Assert.NotEqual("db-1", database!.Id);
        Assert.Equal(stored.NoteId, database.HostNoteId);
        Assert.Equal(["First"], (await kit.Databases.ListRowsAsync(database.Id)).Select(row => row.Title));
        Assert.Equal("db-1", DatabaseIn(await NoteAsync(kit, "host")));
    }

    [Fact]
    public async Task A_copied_page_that_shows_a_database_of_another_page_goes_on_showing_that_one()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", Row("r0", "First"));
        var other = NewNote("other");
        other.Blocks = [DatabaseBlock("db-1")];
        await kit.Notes.PutAsync(other);

        var copy = await kit.Databases.CopyNoteAsync("other", "Other copy", 0);

        Assert.Equal("db-1", DatabaseIn(await NoteAsync(kit, copy!.NoteId)));
        Assert.Equal("host", (await kit.Databases.GetAsync("db-1"))!.HostNoteId);
    }

    [Fact]
    public async Task A_copy_with_nowhere_to_go_writes_nothing()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", Row("r0", "First"));
        await kit.Notes.PutAsync(NewNote("held"));
        await kit.Notes.CaptureNoteAsync("held", "entry");

        Assert.Equal(DatabaseFailureKind.DatabaseMissing, (await kit.Databases.CopyAsync("missing", "host")).Failure!.Kind);
        Assert.Equal(DatabaseFailureKind.HostUnavailable, (await kit.Databases.CopyAsync("db-1", "missing")).Failure!.Kind);
        Assert.Equal(DatabaseFailureKind.HostUnavailable, (await kit.Databases.CopyAsync("db-1", "held")).Failure!.Kind);
        Assert.Null(await kit.Databases.CopyNoteAsync("held", "Copy", 0));

        Assert.Equal(1, await kit.ScalarAsync("SELECT COUNT(*) FROM Databases"));
        Assert.Equal(1, await kit.ScalarAsync("SELECT COUNT(*) FROM DatabaseRows"));
        Assert.Equal(3, (await kit.IndexAsync()).Count);
    }

    [Fact]
    public async Task Five_thousand_rows_copy_in_one_write()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", [.. NewRows(5_000)]);

        var clock = Stopwatch.StartNew();
        var copyId = (await kit.Databases.CopyAsync("db-1", "host")).Value!;
        output.WriteLine($"copied 5,000 rows in {clock.ElapsedMilliseconds} ms");

        Assert.Equal(5_000, (await kit.Databases.ListRowsAsync(copyId)).Count);
    }
}
