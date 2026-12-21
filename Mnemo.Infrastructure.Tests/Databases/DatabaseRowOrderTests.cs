using System.Diagnostics;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Databases.Export;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.ProfileBackup;
using Xunit.Abstractions;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>The row order of each view: moves, new rows, copies, deletion and clean-up over the real store.</summary>
public sealed class DatabaseRowOrderTests(ITestOutputHelper output)
{
    private const string Views = """[{"id":"viewaaaa","layout":"table","order":"a"},{"id":"viewbbbb","layout":"board","order":"b"},{"id":"viewcccc","layout":"list","order":"c"}]""";

    private static readonly string[] ViewIds = ["viewaaaa", "viewbbbb", "viewcccc"];

    private static async Task<NoteStoreKit> KitAsync(int rows = 3, string views = Views)
    {
        var kit = new NoteStoreKit();
        var host = NewNote("host");
        host.Blocks = [new Block { Type = BlockType.Database, Payload = new DatabasePayload("db-1"), Spans = [InlineSpan.Plain(string.Empty)] }];
        var record = NewDatabase("host", "db-1") with { Views = DatabaseSchemaCodec.DecodeViews(views) };
        var created = await kit.Databases.CreateAsync(record, host, NewRows(rows));
        Assert.True(created.IsSuccess, created.ErrorMessage);
        return kit;
    }

    private static async Task<List<string>> OrderAsync(NoteStoreKit kit, string viewId, string databaseId = "db-1") =>
        [.. Ordered(await kit.Databases.ListRowsAsync(databaseId), viewId).Select(row => row.NoteId)];

    private static IEnumerable<DatabaseRow> Ordered(IEnumerable<DatabaseRow> rows, string viewId) =>
        rows.OrderBy(row => row.KeyIn(viewId), StringComparer.Ordinal).ThenBy(row => row.NoteId, StringComparer.Ordinal);

    private static Task<long> EntriesAsync(NoteStoreKit kit, string where = "1 = 1") =>
        kit.ScalarAsync($"SELECT COUNT(*) FROM DatabaseRowOrders WHERE {where}");

    private static async Task<RowPlaced> PlaceAsync(NoteStoreKit kit, string noteId, string viewId, string? after = null, string? before = null)
    {
        var result = await kit.Databases.PlaceRowAsync(noteId, viewId, after, before);
        Assert.True(result.IsSuccess, result.ErrorMessage);
        return result.Value!;
    }

    // ---- Moves ----------------------------------------------------------------------------------

    [Fact]
    public async Task A_move_changes_one_view_and_neither_the_row_nor_its_edit_stamp()
    {
        await using var kit = await KitAsync();
        var before = (await kit.Databases.GetRowAsync("row-2"))!;
        kit.Time.UtcNow = kit.Time.UtcNow.AddHours(1);

        var placed = await PlaceAsync(kit, "row-2", "viewbbbb", before: "row-0");

        Assert.Null(placed.PreviousKey);
        Assert.Equal(["row-2", "row-0", "row-1"], await OrderAsync(kit, "viewbbbb"));
        Assert.Equal(["row-0", "row-1", "row-2"], await OrderAsync(kit, "viewaaaa"));
        Assert.Equal(["row-0", "row-1", "row-2"], await OrderAsync(kit, "viewcccc"));
        var after = (await kit.Databases.GetRowAsync("row-2"))!;
        Assert.Equal(before.SortKey, after.SortKey);
        Assert.Equal(before.UpdatedAt, after.UpdatedAt);
        Assert.Equal(placed.Row.Orders, after.Orders);

        var again = await PlaceAsync(kit, "row-2", "viewbbbb", after: "row-0");
        Assert.Equal(after.Orders["viewbbbb"], again.PreviousKey);
        Assert.Equal(1, await EntriesAsync(kit));
    }

    [Fact]
    public async Task A_row_goes_directly_after_the_one_above_even_past_rows_a_filter_hides()
    {
        await using var kit = await KitAsync(5);

        await PlaceAsync(kit, "row-4", "viewaaaa", after: "row-0", before: "row-3");

        Assert.Equal(["row-0", "row-4", "row-1", "row-2", "row-3"], await OrderAsync(kit, "viewaaaa"));
    }

    [Fact]
    public async Task Placing_reports_each_refusal_with_its_kind_and_writes_nothing()
    {
        await using var kit = await KitAsync(views: """[{"id":"viewaaaa","layout":"table","order":"a"},{"id":"rawview1","name":5}]""");
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-2"), null, [new NewRow(NewNote("other-0"))])).IsSuccess);

        var results = new (DatabaseFailureKind Kind, DatabaseResult<RowPlaced> Result)[]
        {
            (DatabaseFailureKind.RowMissing, await kit.Databases.PlaceRowAsync("ghost", "viewaaaa", null, null)),
            (DatabaseFailureKind.ViewMissing, await kit.Databases.PlaceRowAsync("row-0", "p8w2n5qr", null, null)),
            (DatabaseFailureKind.ViewMissing, await kit.Databases.PlaceRowAsync("row-0", "rawview1", null, null)),
            (DatabaseFailureKind.NeighbourNotInDatabase, await kit.Databases.PlaceRowAsync("row-0", "viewaaaa", "other-0", null)),
            (DatabaseFailureKind.NeighboursOutOfOrder, await kit.Databases.PlaceRowAsync("row-0", "viewaaaa", "row-2", "row-1")),
            (DatabaseFailureKind.NeighboursOutOfOrder, await kit.Databases.PlaceRowAsync("row-0", "viewaaaa", "row-0", null)),
        };

        Assert.All(results, item => Assert.Equal(item.Kind, item.Result.Failure!.Kind));
        Assert.Equal(0, await EntriesAsync(kit));
    }

    [Fact]
    public async Task Two_rows_with_the_same_key_refuse_a_row_between_them()
    {
        await using var kit = await KitAsync();
        await kit.ExecAsync("INSERT INTO DatabaseRowOrders VALUES ('db-1', 'row-0', 'viewaaaa', 'k'), ('db-1', 'row-1', 'viewaaaa', 'k')");

        var between = await kit.Databases.PlaceRowAsync("row-2", "viewaaaa", "row-0", "row-1");

        Assert.Equal(DatabaseFailureKind.NeighboursOutOfOrder, between.Failure!.Kind);
    }

    [Fact]
    public async Task Putting_a_place_back_undoes_and_redoes_a_chain_of_moves_and_refuses_after_another_move()
    {
        await using var kit = await KitAsync();
        var first = await PlaceAsync(kit, "row-0", "viewaaaa", after: "row-1");
        var second = await PlaceAsync(kit, "row-0", "viewaaaa", after: "row-2");
        var (one, two) = (first.Row.Orders["viewaaaa"], second.Row.Orders["viewaaaa"]);
        await PlaceAsync(kit, "row-0", "viewbbbb", after: "row-2");

        async Task RestoreAsync(string? expect, string? set, params string[] order)
        {
            var result = await kit.Databases.RestoreRowPlaceAsync("row-0", "viewaaaa", expect, set);
            Assert.True(result.IsSuccess, result.ErrorMessage);
            Assert.Equal(expect, result.Value!.PreviousKey);
            Assert.Equal(order, await OrderAsync(kit, "viewaaaa"));
        }

        await RestoreAsync(two, one, "row-1", "row-0", "row-2");
        await RestoreAsync(one, null, "row-0", "row-1", "row-2");
        await RestoreAsync(null, one, "row-1", "row-0", "row-2");
        await RestoreAsync(one, two, "row-1", "row-2", "row-0");
        Assert.Equal(["row-1", "row-2", "row-0"], await OrderAsync(kit, "viewbbbb"));

        var stale = await kit.Databases.RestoreRowPlaceAsync("row-0", "viewaaaa", one, null);
        Assert.Equal(DatabaseFailureKind.RowMoved, stale.Failure!.Kind);
        Assert.Equal(["row-1", "row-2", "row-0"], await OrderAsync(kit, "viewaaaa"));
        await Assert.ThrowsAsync<ArgumentException>(() => kit.Databases.RestoreRowPlaceAsync("row-0", "viewaaaa", two, "BAD"));
    }

    // ---- New rows and copies --------------------------------------------------------------------

    [Fact]
    public async Task A_new_row_goes_where_it_was_made_and_to_the_end_of_the_other_views()
    {
        await using var kit = await KitAsync();
        // The key of row-0 at the end of the board is above every starting key.
        await PlaceAsync(kit, "row-0", "viewbbbb");

        var middle = await kit.Databases.CreateRowsAsync("db-1", NewRows(2, "mid"), "row-0", viewId: "viewaaaa");
        Assert.True(middle.IsSuccess, middle.ErrorMessage);
        Assert.Equal(["row-0", "mid-0", "mid-1", "row-1", "row-2"], await OrderAsync(kit, "viewaaaa"));
        Assert.Equal(["row-1", "row-2", "row-0", "mid-0", "mid-1"], await OrderAsync(kit, "viewbbbb"));
        Assert.Equal(["row-0", "row-1", "row-2", "mid-0", "mid-1"], await OrderAsync(kit, "viewcccc"));
        Assert.Equal(3, await EntriesAsync(kit));

        Assert.True((await kit.Databases.CreateRowsAsync("db-1", NewRows(2, "end"), "mid-1", viewId: "viewcccc")).IsSuccess);
        Assert.Equal(3, await EntriesAsync(kit));
        Assert.Equal(["row-0", "row-1", "row-2", "mid-0", "mid-1", "end-0", "end-1"], await OrderAsync(kit, "viewcccc"));

        var unknown = await kit.Databases.CreateRowsAsync("db-1", NewRows(1, "x"), "row-0", viewId: "nope");
        Assert.Equal(DatabaseFailureKind.ViewMissing, unknown.Failure!.Kind);
    }

    [Fact]
    public async Task New_rows_go_before_a_row_or_between_two_in_the_named_view()
    {
        await using var kit = await KitAsync();
        await PlaceAsync(kit, "row-2", "viewaaaa", before: "row-0");

        Assert.True((await kit.Databases.CreateRowsAsync("db-1", NewRows(2, "top"), null, "row-2", "viewaaaa")).IsSuccess);
        Assert.True((await kit.Databases.CreateRowsAsync("db-1", NewRows(1, "mid"), "row-2", "row-0", "viewaaaa")).IsSuccess);
        var reversed = await kit.Databases.CreateRowsAsync("db-1", NewRows(1, "bad"), "row-0", "row-2", "viewaaaa");

        Assert.Equal(["top-0", "top-1", "row-2", "mid-0", "row-0", "row-1"], await OrderAsync(kit, "viewaaaa"));
        Assert.Equal(["row-0", "row-1", "row-2", "top-0", "top-1", "mid-0"], await OrderAsync(kit, "viewbbbb"));
        Assert.Equal(DatabaseFailureKind.NeighboursOutOfOrder, reversed.Failure!.Kind);
    }

    [Fact]
    public async Task A_move_that_names_no_view_leaves_the_views_the_row_was_placed_in()
    {
        await using var kit = await KitAsync(4);
        await PlaceAsync(kit, "row-3", "viewaaaa", after: "row-1");
        await PlaceAsync(kit, "row-1", "viewbbbb");

        Assert.True((await kit.Databases.MoveRowAsync("row-3", null, "row-0")).IsSuccess);
        Assert.True((await kit.Databases.MoveRowAsync("row-0", "row-1", "row-2")).IsSuccess);

        Assert.Equal(["row-3", "row-1", "row-0", "row-2"], await OrderAsync(kit, "viewcccc"));
        Assert.Equal(["row-3", "row-0", "row-2", "row-1"], await OrderAsync(kit, "viewbbbb"));
        Assert.Equal(["row-1", "row-0", "row-3", "row-2"], await OrderAsync(kit, "viewaaaa"));
    }

    [Fact]
    public async Task A_commit_is_raised_for_a_change_of_place_and_not_for_a_refusal_or_a_place_already_held()
    {
        await using var kit = await KitAsync();
        var seen = new List<string?>();
        kit.Databases.Committed += (_, commit) => seen.Add(commit.DatabaseId);

        var key = (await PlaceAsync(kit, "row-0", "viewaaaa")).Row.Orders["viewaaaa"];
        Assert.Equal(["db-1"], seen);
        await kit.Databases.PlaceRowAsync("row-0", "nope", null, null);
        await kit.Databases.RestoreRowPlaceAsync("row-0", "viewaaaa", key, key);
        await kit.Databases.RestoreRowPlaceAsync("row-0", "viewaaaa", "k", null);
        Assert.Equal(["db-1"], seen);
        await kit.Databases.RestoreRowPlaceAsync("row-0", "viewaaaa", key, null);
        Assert.Equal(["db-1", "db-1"], seen);
    }

    [Fact]
    public async Task Pasted_rows_are_placed_in_the_named_view()
    {
        await using var kit = await KitAsync();
        await PlaceAsync(kit, "row-2", "viewbbbb", before: "row-0");

        var batch = new DatabaseBatch([], new BatchNewRows("row-2", [new BatchNewRow("One"), new BatchNewRow("Two")], "viewbbbb"));
        var result = await kit.Databases.ApplyBatchAsync("db-1", batch);

        Assert.True(result.IsSuccess, result.ErrorMessage);
        var made = result.Value!.Created;
        Assert.Equal(["row-2", made[0], made[1], "row-0", "row-1"], await OrderAsync(kit, "viewbbbb"));
        Assert.Equal(["row-0", "row-1", "row-2", made[0], made[1]], await OrderAsync(kit, "viewaaaa"));
        Assert.All(result.Value.Rows, row => Assert.Equal(["viewbbbb"], row.Orders.Keys));
        var unknown = await kit.Databases.ApplyBatchAsync("db-1", new DatabaseBatch([], new BatchNewRows(null, [new BatchNewRow("x")], "nope")));
        Assert.Equal(DatabaseFailureKind.ViewMissing, unknown.Failure!.Kind);
    }

    [Fact]
    public async Task A_write_to_a_cell_answers_with_the_places_of_the_row()
    {
        await using var kit = await KitAsync();
        var placed = await PlaceAsync(kit, "row-0", "viewaaaa");

        var batch = await kit.Databases.ApplyBatchAsync("db-1", new DatabaseBatch([new BatchWrite("row-0", new Dictionary<string, BatchCell> { ["k3m9x2ab"] = new(new OptionCell("status", "opt11111")) })]));
        var single = await kit.Databases.UpdateRowAsync("row-0", row => row with { Values = new Dictionary<string, CellValue>() });

        Assert.Equal(placed.Row.Orders, Assert.Single(batch.Value!.Rows).Orders);
        Assert.Equal(placed.Row.Orders, single!.Orders);
    }

    [Fact]
    public async Task A_copied_row_sits_right_after_the_source_in_every_view()
    {
        await using var kit = await KitAsync(4);
        await PlaceAsync(kit, "row-1", "viewaaaa");
        await PlaceAsync(kit, "row-1", "viewbbbb", before: "row-0");

        var copy = (await kit.Databases.CopyRowAsync("db-1", "row-1")).Value!;

        Assert.Equal(["row-0", "row-2", "row-3", "row-1", copy.NoteId], await OrderAsync(kit, "viewaaaa"));
        Assert.Equal(["row-1", copy.NoteId, "row-0", "row-2", "row-3"], await OrderAsync(kit, "viewbbbb"));
        Assert.Equal(["row-0", "row-1", copy.NoteId, "row-2", "row-3"], await OrderAsync(kit, "viewcccc"));
        Assert.Equal(["viewaaaa", "viewbbbb"], copy.Orders.Keys.Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task A_copied_database_or_page_keeps_the_order_of_every_view()
    {
        await using var kit = await KitAsync(5);
        await PlaceAsync(kit, "row-4", "viewaaaa", before: "row-0");
        await PlaceAsync(kit, "row-0", "viewbbbb", after: "row-2");
        await kit.ExecAsync("INSERT INTO DatabaseRowOrders VALUES ('db-1', 'row-1', 'gone1111', 'k')");

        var ids = new List<string> { (await kit.Databases.CopyAsync("db-1", "host")).Value! };
        var page = (await kit.Databases.CopyNoteAsync("host", "Copy", 1))!;
        ids.Add(Assert.Single(page.Blocks!.Select(block => block.Payload).OfType<DatabasePayload>()).DatabaseId);

        var source = await kit.Databases.ListRowsAsync("db-1");
        foreach (var id in ids)
        {
            var rows = await kit.Databases.ListRowsAsync(id);
            Assert.All(ViewIds, view => Assert.Equal(Ordered(source, view).Select(row => row.Title), Ordered(rows, view).Select(row => row.Title)));
            Assert.Equal(2, await EntriesAsync(kit, $"DatabaseId = '{id}'"));
        }
    }

    [Fact]
    public async Task A_view_given_another_views_order_starts_the_same_and_then_goes_its_own_way()
    {
        await using var kit = await KitAsync();
        await PlaceAsync(kit, "row-2", "viewaaaa", before: "row-0");

        await kit.Databases.UpdateWithChangeAsync("db-1", record => new DatabaseRowsChange(
            record with { Views = [.. record.Views, Element<DatabaseView>.Of(new DatabaseView("viewdddd") { Layout = "table", Order = "d" })] },
            null) { Order = new ViewOrderCopy("viewaaaa", "viewdddd") });

        Assert.Equal(["row-2", "row-0", "row-1"], await OrderAsync(kit, "viewdddd"));
        await PlaceAsync(kit, "row-0", "viewdddd");
        Assert.Equal(["row-2", "row-1", "row-0"], await OrderAsync(kit, "viewdddd"));
        Assert.Equal(["row-2", "row-0", "row-1"], await OrderAsync(kit, "viewaaaa"));
    }

    // ---- Every operation against a plain list ---------------------------------------------------

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    [InlineData(3)]
    public async Task Random_moves_new_rows_copies_and_deletions_match_a_list_for_each_view(int seed)
    {
        await using var kit = await KitAsync(6);
        var random = new Random(seed);
        var model = ViewIds.ToDictionary(view => view, _ => Enumerable.Range(0, 6).Select(i => $"row-{i}").ToList());
        var trash = new Dictionary<string, string>();

        for (var step = 0; step < 150; step++)
        {
            var view = ViewIds[random.Next(3)];
            var list = model[view];
            var shown = list.Where(id => !trash.ContainsValue(id)).ToList();
            var row = shown[random.Next(shown.Count)];
            var other = shown[random.Next(shown.Count)];
            switch (random.Next(8))
            {
                case 0 or 1 or 2 when row != other:
                    list.Remove(row);
                    if (random.Next(2) == 0)
                    {
                        await PlaceAsync(kit, row, view, after: other);
                        list.Insert(list.IndexOf(other) + 1, row);
                    }
                    else
                    {
                        await PlaceAsync(kit, row, view, before: other);
                        list.Insert(list.IndexOf(other), row);
                    }

                    break;
                case 3:
                    await PlaceAsync(kit, row, view);
                    list.Remove(row);
                    list.Add(row);
                    break;
                case 4:
                    var added = $"new-{step}";
                    Assert.True((await kit.Databases.CreateRowsAsync("db-1", [new NewRow(NewNote(added))], row, viewId: view)).IsSuccess);
                    foreach (var (id, rows) in model)
                        rows.Insert(id == view ? rows.IndexOf(row) + 1 : rows.Count, added);
                    break;
                case 5:
                    var copy = (await kit.Databases.CopyRowAsync("db-1", row)).Value!.NoteId;
                    foreach (var rows in model.Values)
                        rows.Insert(rows.IndexOf(row) + 1, copy);
                    break;
                case 6 when shown.Count > 3:
                    await kit.Notes.CaptureNoteAsync(row, $"entry-{step}");
                    trash[$"entry-{step}"] = row;
                    break;
                case 7 when trash.Count > 0:
                    var (entry, held) = trash.First();
                    trash.Remove(entry);
                    if (random.Next(2) == 0)
                    {
                        await kit.Notes.RestoreNoteAsync(entry);
                        break;
                    }

                    await kit.Notes.PurgeNoteAsync(entry);
                    foreach (var rows in model.Values)
                        rows.Remove(held);
                    break;
            }

            var stored = await kit.Databases.ListRowsAsync("db-1");
            foreach (var (id, rows) in model)
                Assert.Equal(rows.Where(noteId => !trash.ContainsValue(noteId)), Ordered(stored, id).Select(item => item.NoteId));
        }

        Assert.Equal(0, await EntriesAsync(kit, "NoteId NOT IN (SELECT NoteId FROM DatabaseRows)"));
    }

    // ---- Opening, cost, backup and exports ------------------------------------------------------

    [Fact]
    public async Task A_version_one_file_opens_with_the_same_order_in_every_view_and_its_rows_unchanged()
    {
        await using var kit = await KitAsync(4);
        Assert.True((await kit.Databases.MoveRowAsync("row-3", null, "row-0")).IsSuccess);
        await kit.ExecAsync("DROP TABLE DatabaseRowOrders");
        await kit.ExecAsync("UPDATE DatabaseSchemaVersion SET Version = 1");
        const string Dump = "SELECT group_concat(NoteId || SortKey || ValuesJson || UpdatedAt, '|') FROM (SELECT * FROM DatabaseRows ORDER BY NoteId)";
        var before = await kit.TextAsync(Dump);

        var reopened = new DatabaseStore(kit.Notes, kit.Logger, kit.Time);
        await reopened.InitializeAsync();

        Assert.Equal(before, await kit.TextAsync(Dump));
        Assert.Equal("2", await kit.TextAsync("SELECT MAX(Version) FROM DatabaseSchemaVersion"));
        Assert.Equal(0, await EntriesAsync(kit));
        foreach (var view in ViewIds)
            Assert.Equal(["row-3", "row-0", "row-1", "row-2"], await OrderAsync(kit, view));
    }

    [Fact]
    public async Task At_ten_thousand_rows_a_move_writes_one_entry_and_copies_land_after_their_rows()
    {
        await using var kit = await KitAsync(10_000);
        // The most entries there can be: every row placed by hand in every view.
        await kit.ExecAsync($"INSERT INTO DatabaseRowOrders SELECT DatabaseId, NoteId, value, SortKey || 'v' FROM DatabaseRows, json_each('{System.Text.Json.JsonSerializer.Serialize(ViewIds)}')");
        await kit.ExecAsync("CREATE TABLE Writes (N INTEGER)");
        foreach (var table in new[] { "DatabaseRows", "DatabaseRowOrders", "Databases", "Storage" })
        {
            foreach (var verb in new[] { "INSERT", "UPDATE", "DELETE" })
                await kit.ExecAsync($"CREATE TRIGGER Count{verb}{table} AFTER {verb} ON {table} BEGIN INSERT INTO Writes VALUES (1); END");
        }

        var watch = Stopwatch.StartNew();
        for (var i = 0; i < 20; i++)
            await PlaceAsync(kit, $"row-{9_000 + i}", "viewaaaa", after: $"row-{i * 50}");
        output.WriteLine($"move: {watch.Elapsed.TotalMilliseconds / 20:F1} ms each");
        Assert.Equal(20, await kit.ScalarAsync("SELECT COUNT(*) FROM Writes"));
        var order = await OrderAsync(kit, "viewaaaa");
        for (var i = 0; i < 20; i++)
            Assert.Equal(order.IndexOf($"row-{i * 50}") + 1, order.IndexOf($"row-{9_000 + i}"));

        watch.Restart();
        var copies = new List<string>();
        for (var i = 0; i < 200; i++)
            copies.Add((await kit.Databases.CopyRowAsync("db-1", $"row-{i}")).Value!.NoteId);
        output.WriteLine($"copy: {watch.Elapsed.TotalMilliseconds / 200:F1} ms each");
        foreach (var view in ViewIds)
        {
            var at = (await OrderAsync(kit, view)).Select((id, index) => (id, index)).ToDictionary(item => item.id, item => item.index);
            for (var i = 0; i < copies.Count; i++)
                Assert.Equal(at[$"row-{i}"] + 1, at[copies[i]]);
        }

        watch.Restart();
        Assert.Equal(10_200, (await kit.Databases.ListRowsAsync("db-1")).Count);
        output.WriteLine($"list: {watch.Elapsed.TotalMilliseconds:F1} ms");
    }

    [Fact]
    public async Task A_backup_copy_keeps_the_places()
    {
        await using var kit = await KitAsync();
        await PlaceAsync(kit, "row-2", "viewaaaa", before: "row-0");
        var path = kit.DatabasePath + ".backup";
        await kit.ExecAsync("VACUUM INTO $path", ("$path", path));

        await ProfileBackupDatabase.SanitizeAndDescribeAsync(path, CancellationToken.None);

        await using var connection = new SqliteConnection($"Data Source={path};Pooling=False");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT NoteId || ViewId FROM DatabaseRowOrders";
        Assert.Equal("row-2viewaaaa", await cmd.ExecuteScalarAsync());
    }

    [Fact]
    public async Task An_exported_table_follows_the_order_of_the_first_view()
    {
        await using var kit = await KitAsync();
        await PlaceAsync(kit, "row-2", "viewaaaa", before: "row-0");
        await PlaceAsync(kit, "row-0", "viewbbbb");
        var block = new Block { Type = BlockType.Database, Payload = new DatabasePayload("db-1") };

        var tables = await DatabaseTables.ForBlocksAsync(kit.Databases, [block], _ => string.Empty, maxRows: 2);

        Assert.Equal(["Row 2", "Row 0"], tables["db-1"].Rows.Select(row => row[0]));
    }

    // ---- Deletion and clean-up ------------------------------------------------------------------

    [Fact]
    public async Task Purging_removes_the_places_of_the_row_and_of_the_database()
    {
        await using var kit = await KitAsync();
        await PlaceAsync(kit, "row-0", "viewaaaa");
        await PlaceAsync(kit, "row-0", "viewbbbb");
        await PlaceAsync(kit, "row-1", "viewaaaa");
        await kit.Notes.CaptureNoteAsync("row-0", "e1");
        Assert.Equal(3, await EntriesAsync(kit));

        await kit.Notes.PurgeNoteAsync("e1");
        Assert.Equal(1, await EntriesAsync(kit));

        // Held by an entry of its own, row-1 is detached and not destroyed when its host goes.
        await kit.Notes.CaptureNoteAsync("row-1", "own");
        await kit.Notes.CaptureNoteAsync("host", "e2");
        await kit.Notes.PurgeNoteAsync("e2");
        Assert.Equal(0, await EntriesAsync(kit));
    }

    [Fact]
    public async Task The_repair_removes_the_places_of_rows_and_views_that_are_gone_and_keeps_the_rest()
    {
        await using var kit = await KitAsync(views: """[{"id":"viewaaaa","layout":"table","order":"a"},{"id":"rawview1","name":5}]""");
        await PlaceAsync(kit, "row-0", "viewaaaa");
        await kit.ExecAsync(
            """
            INSERT INTO DatabaseRowOrders VALUES
                ('db-1', 'row-1', 'rawview1', 'k'), ('db-1', 'row-1', 'gone1111', 'k'), ('db-1', 'purged', 'viewaaaa', 'k'), ('db-gone', 'row-1', 'viewaaaa', 'k')
            """);

        await kit.Databases.RepairAsync();

        Assert.Equal("row-0viewaaaa,row-1rawview1", await kit.TextAsync("SELECT group_concat(NoteId || ViewId, ',') FROM (SELECT * FROM DatabaseRowOrders ORDER BY NoteId)"));
    }

    [Fact]
    public async Task The_repair_runs_with_no_database_left_and_skips_one_whose_views_cannot_be_read()
    {
        await using var kit = await KitAsync();
        await PlaceAsync(kit, "row-0", "viewaaaa");
        await kit.ExecAsync("UPDATE Databases SET ViewsJson = '{broken'");
        await kit.Databases.RepairAsync();
        Assert.Equal(1, await EntriesAsync(kit));

        await kit.ExecAsync("UPDATE Databases SET ViewsJson = '[]', CreatedAt = 'broken', InHostBody = 0");
        await kit.Databases.RepairAsync();
        Assert.Equal(1, await EntriesAsync(kit));
        Assert.Equal(1, await kit.ScalarAsync("SELECT InHostBody FROM Databases"));

        await kit.ExecAsync("DELETE FROM Databases");
        await kit.Databases.RepairAsync();
        Assert.Equal(0, await EntriesAsync(kit));
    }

    [Fact]
    public async Task A_deleted_view_keeps_its_order_for_an_undo_until_the_next_start()
    {
        await using var kit = await KitAsync();
        await PlaceAsync(kit, "row-2", "viewbbbb", before: "row-0");
        var views = (await kit.Databases.GetAsync("db-1"))!.Views;
        await kit.Databases.UpdateAsync("db-1", record => record with { Views = [views[0], views[2]] });

        await kit.Databases.RepairAsync();
        await kit.Databases.UpdateAsync("db-1", record => record with { Views = views });
        Assert.Equal(["row-2", "row-0", "row-1"], await OrderAsync(kit, "viewbbbb"));

        await kit.Databases.UpdateAsync("db-1", record => record with { Views = [views[0], views[2]] });
        await new DatabaseStore(kit.Notes, kit.Logger, kit.Time).RepairAsync();
        Assert.Equal(0, await EntriesAsync(kit));
    }
}
