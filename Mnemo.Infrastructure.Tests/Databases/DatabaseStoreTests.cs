using System.Globalization;
using System.Text.Json;
using Mnemo.Core.Identity;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

public sealed class DatabaseStoreTests
{
    private const string TimePattern = @"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}\+00:00$";

    [Fact]
    public async Task Creating_a_database_with_a_new_host_note_and_three_rows_stores_everything()
    {
        await using var kit = new NoteStoreKit();
        var host = NewNote("host", "Tasks page", folderId: "folder-1");
        var rows = NewRows(3);
        rows[0] = rows[0] with { Values = new Dictionary<string, CellValue> { ["k3m9x2ab"] = new OptionCell("status", "opt11111") } };

        var result = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), host, rows);

        Assert.True(result.IsSuccess, result.ErrorMessage);
        var created = result.Value!;
        Assert.Equal("host", created.Database.HostNoteId);
        Assert.Equal(kit.Time.GetUtcNow(), created.Database.CreatedAt);
        Assert.Equal(["row-0", "row-1", "row-2"], created.Rows.Select(r => r.NoteId));

        var stored = await kit.StoredNotesAsync();
        Assert.Equal(4, stored.Count);
        Assert.Null(stored["host"].ParentNoteId);
        Assert.All(rows.Select(r => stored[r.Note.NoteId]), n =>
        {
            Assert.Equal("host", n.ParentNoteId);
            Assert.Equal("folder-1", n.FolderId);
        });
        Assert.Equal(4, (await kit.IndexAsync()).Count);

        var database = await kit.Databases.GetAsync("db-1");
        Assert.Equal("Tasks page", stored["host"].Title);
        Assert.Equal("Tasks", database!.Title);
        Assert.Equal(2, database.Properties.Count);
        Assert.Single(await kit.Databases.ListByHostAsync("host"));

        var listed = await kit.Databases.ListRowsAsync("db-1");
        Assert.Equal(["row-0", "row-1", "row-2"], listed.Select(r => r.NoteId));
        Assert.Equal("opt11111", ((OptionCell)listed[0].Values["k3m9x2ab"]).OptionId);
        Assert.All(listed, r => Assert.Matches(TimePattern, r.CreatedAt!.Value.ToString("O", CultureInfo.InvariantCulture)));
    }

    [Fact]
    public async Task Creating_with_an_existing_host_checks_it_inside_the_transaction()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host", folderId: "f"));

        var created = await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, NewRows(2));
        var missing = await kit.Databases.CreateAsync(NewDatabase("nowhere", "db-2"), null, NewRows(2, "other"));

        Assert.True(created.IsSuccess);
        Assert.False(missing.IsSuccess);
        Assert.Equal(DatabaseFailureKind.HostUnavailable, missing.Failure!.Kind);
        Assert.Null(await kit.Databases.GetAsync("db-2"));
        Assert.Equal(3, (await kit.StoredNotesAsync()).Count);
    }

    [Fact]
    public async Task A_failure_inside_the_create_rolls_back_notes_index_and_rows_and_announces_nothing()
    {
        await using var kit = new NoteStoreKit();
        await kit.Databases.InitializeAsync();
        var changesBefore = kit.Changes.Count;
        var hintsBefore = kit.Hints.Seen.Count;
        var rows = NewRows(3);
        rows[2] = rows[2] with { Values = new Dictionary<string, CellValue> { ["n"] = new NumberCell(double.NaN) } };

        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() => kit.Databases.CreateAsync(NewDatabase("h"), NewNote("h"), rows));

        Assert.Empty(await kit.StoredNotesAsync());
        Assert.Empty(await kit.IndexAsync());
        Assert.Equal("0", await kit.TextAsync("SELECT COUNT(*) FROM Databases"));
        Assert.Equal("0", await kit.TextAsync("SELECT COUNT(*) FROM DatabaseRows"));
        Assert.Equal(changesBefore, kit.Changes.Count);
        Assert.Equal(hintsBefore, kit.Hints.Seen.Count);
    }

    [Fact]
    public async Task A_database_id_that_is_taken_is_refused()
    {
        await using var kit = new NoteStoreKit();
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("h", "db-1"), NewNote("h"), [])).IsSuccess);

        var again = await kit.Databases.CreateAsync(NewDatabase("h2", "db-1"), NewNote("h2"), NewRows(1));

        Assert.False(again.IsSuccess);
        Assert.Equal(DatabaseFailureKind.IdTaken, again.Failure!.Kind);
        Assert.Single(await kit.StoredNotesAsync());
    }

    [Fact]
    public async Task A_host_that_is_held_by_the_trash_is_refused_as_unavailable()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        await kit.Databases.InitializeAsync();
        await kit.Notes.CaptureNoteAsync("host", "entry-1");

        var refused = await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, []);

        Assert.Equal(DatabaseFailureKind.HostUnavailable, refused.Failure!.Kind);
        Assert.Null(await kit.Databases.GetAsync("db-1"));
    }

    [Fact]
    public async Task A_note_that_is_already_a_row_is_refused_as_taken()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, NewRows(1))).IsSuccess);

        var refused = await kit.Databases.CreateAsync(NewDatabase("host", "db-2"), null, NewRows(1));

        Assert.Equal(DatabaseFailureKind.RowTaken, refused.Failure!.Kind);
        Assert.Null(await kit.Databases.GetAsync("db-2"));
    }

    [Fact]
    public async Task Creating_rows_makes_a_thousand_distinct_sids_apart_from_every_stored_note()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host", folderId: "f"));
        foreach (var i in Enumerable.Range(0, 50))
            await kit.Notes.PutAsync(NewNote($"old-{i}"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, [])).IsSuccess);
        var progress = new List<int>();

        var result = await kit.Databases.CreateRowsAsync("db-1", NewRows(2000), null, progress: new SynchronousProgress(progress.Add));

        Assert.True(result.IsSuccess, result.ErrorMessage);
        var stored = await kit.StoredNotesAsync();
        Assert.Equal(2051, stored.Count);
        Assert.Equal(2051, stored.Values.Select(n => n.Sid).Distinct().Count());
        Assert.All(stored.Values, n => Assert.True(Sid.IsWellFormedNoteSid(n.Sid), n.Sid));
        var index = await kit.IndexAsync();
        Assert.Equal(2051, index.Count);
        Assert.Equal(2051, index.Distinct().Count());
        Assert.All(result.Value!, row =>
        {
            Assert.Equal("host", stored[row.NoteId].ParentNoteId);
            Assert.Equal("f", stored[row.NoteId].FolderId);
        });
        Assert.Equal(2000, progress.Count);
    }

    [Fact]
    public async Task Created_rows_have_ordered_keys_and_a_projection_in_the_pinned_time_form()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, [])).IsSuccess);
        var rows = NewRows(2000);
        rows[5].Note.Emoji = "x";
        rows[6].Note.CreatedAt = new DateTime(2021, 3, 4, 5, 6, 7, DateTimeKind.Utc);

        var result = await kit.Databases.CreateRowsAsync("db-1", rows, null);

        var made = result.Value!;
        Assert.Equal(2000, made.Count);
        for (var i = 1; i < made.Count; i++)
            Assert.True(string.CompareOrdinal(made[i - 1].SortKey, made[i].SortKey) < 0);
        Assert.All(made, r => Assert.True(SortKeys.IsValid(r.SortKey)));
        Assert.True(made.Max(r => r.SortKey.Length) <= 7, $"{made.Max(r => r.SortKey.Length)}");

        var listed = await kit.Databases.ListRowsAsync("db-1");
        Assert.Equal(made.Select(r => r.NoteId), listed.Select(r => r.NoteId));
        Assert.Equal("x", listed[5].Emoji);
        Assert.Equal("Row 5", listed[5].Title);
        Assert.Equal(new DateTimeOffset(2021, 3, 4, 5, 6, 7, TimeSpan.Zero), listed[6].CreatedAt);
        var stored = await kit.StoredNotesAsync();
        Assert.All(listed, r =>
        {
            Assert.Equal(DatabaseSqlMapTime(stored[r.NoteId].CreatedAt), r.CreatedAt);
            Assert.Equal(DatabaseSqlMapTime(stored[r.NoteId].ModifiedAt), r.ModifiedAt);
        });
        foreach (var column in new[] { "CreatedAt", "ModifiedAt", "UpdatedAt" })
        {
            Assert.Equal("2000", await kit.TextAsync($"SELECT COUNT(*) FROM DatabaseRows WHERE {column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9][0-9][0-9][0-9][0-9]+00:00'"));
        }
    }

    private static DateTimeOffset DatabaseSqlMapTime(DateTime value) =>
        new(DateTime.SpecifyKind(value.Kind == DateTimeKind.Local ? value.ToUniversalTime() : value, DateTimeKind.Utc), TimeSpan.Zero);

    [Fact]
    public async Task Rows_created_after_a_row_land_right_after_it_and_before_the_next()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, NewRows(3, "first"))).IsSuccess);

        var result = await kit.Databases.CreateRowsAsync("db-1", NewRows(40, "mid"), "first-0");

        Assert.True(result.IsSuccess, result.ErrorMessage);
        var order = (await kit.Databases.ListRowsAsync("db-1")).Select(r => r.NoteId).ToList();
        Assert.Equal("first-0", order[0]);
        Assert.Equal(Enumerable.Range(0, 40).Select(i => $"mid-{i}"), order.Skip(1).Take(40));
        Assert.Equal(["first-1", "first-2"], order.Skip(41));
    }

    [Fact]
    public async Task Rows_created_with_no_row_to_follow_go_to_the_end()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, NewRows(2, "a"))).IsSuccess);

        Assert.True((await kit.Databases.CreateRowsAsync("db-1", NewRows(2, "b"), null)).IsSuccess);

        Assert.Equal(["a-0", "a-1", "b-0", "b-1"], (await kit.Databases.ListRowsAsync("db-1")).Select(r => r.NoteId));
    }

    private static async Task<(int Notes, long Rows)> CountsAsync(NoteStoreKit kit) =>
        ((await kit.StoredNotesAsync()).Count, long.Parse(await kit.TextAsync("SELECT COUNT(*) FROM DatabaseRows") ?? "0"));

    [Fact]
    public async Task Creating_rows_is_refused_with_nothing_written_for_a_bad_note_database_host_or_follow_row()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        await kit.Notes.PutAsync(NewNote("plain"));
        await kit.Notes.PutAsync(NewNote("trashed"));
        await kit.Notes.CaptureNoteAsync("trashed", "entry-1");
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, NewRows(2, "a"))).IsSuccess);
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-2"), null, NewRows(1, "other"))).IsSuccess);
        await kit.ExecAsync("INSERT INTO DatabaseRows (NoteId, DatabaseId, SortKey, ValuesJson, UpdatedAt) VALUES ('arrived-early', 'db-2', 'b', '{\"k\":{\"t\":\"check\",\"v\":true}}', '2026-12-02T08:00:00.0000000+00:00')");
        var before = await CountsAsync(kit);
        var changes = kit.Changes.Count;

        var existing = await kit.Databases.CreateRowsAsync("db-1", [new NewRow(NewNote("fresh")), new NewRow(NewNote("plain"))], null);
        var held = await kit.Databases.CreateRowsAsync("db-1", [new NewRow(NewNote("fresh")), new NewRow(NewNote("trashed"))], null);
        var repeated = await kit.Databases.CreateRowsAsync("db-1", [new NewRow(NewNote("dup")), new NewRow(NewNote("dup"))], null);
        var noDatabase = await kit.Databases.CreateRowsAsync("db-missing", NewRows(1, "x"), null);
        var wrongFollow = await kit.Databases.CreateRowsAsync("db-1", NewRows(1, "y"), "other-0");
        var absentFollow = await kit.Databases.CreateRowsAsync("db-1", NewRows(1, "z"), "nope");
        var hasRow = await kit.Databases.CreateRowsAsync("db-1", [new NewRow(NewNote("fresh")), new NewRow(NewNote("arrived-early"))], null);
        var createHasRow = await kit.Databases.CreateAsync(NewDatabase("host", "db-3"), null, [new NewRow(NewNote("fresh")), new NewRow(NewNote("arrived-early"))]);

        Assert.All(new[] { existing, held, repeated, noDatabase, wrongFollow, absentFollow, hasRow }, r => Assert.False(r.IsSuccess));
        Assert.False(createHasRow.IsSuccess);
        Assert.Null(await kit.Databases.GetAsync("db-3"));
        Assert.Equal("db-2", (await kit.Databases.GetRowAsync("arrived-early"))!.DatabaseId);
        Assert.Equal("""{"k":{"t":"check","v":true}}""", await kit.TextAsync("SELECT ValuesJson FROM DatabaseRows WHERE NoteId = 'arrived-early'"));
        Assert.Equal(before, await CountsAsync(kit));
        Assert.Equal(changes, kit.Changes.Count);
    }

    [Fact]
    public async Task Creating_rows_is_refused_when_the_host_is_missing_or_held()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, NewRows(1, "a"))).IsSuccess);
        var before = await CountsAsync(kit);

        await kit.Notes.CaptureNoteAsync("host", "entry-1");
        var held = await kit.Databases.CreateRowsAsync("db-1", NewRows(2, "b"), null);
        await kit.Notes.ReleaseNotesAsync(["entry-1"]);
        await kit.Notes.PurgeNoteAsync("entry-1");
        await kit.ExecAsync("DELETE FROM Storage WHERE Key = 'note_host'");
        var missing = await kit.Databases.CreateRowsAsync("db-1", NewRows(2, "c"), null);

        Assert.False(held.IsSuccess);
        Assert.False(missing.IsSuccess);
        Assert.Equal(before.Rows, (await CountsAsync(kit)).Rows);
        Assert.DoesNotContain("b-0", (await kit.StoredNotesAsync()).Keys);
        Assert.DoesNotContain("c-0", (await kit.StoredNotesAsync()).Keys);
    }

    [Fact]
    public async Task Creating_a_database_is_refused_when_its_host_is_held()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        await kit.Notes.CaptureNoteAsync("host", "entry-1");

        var result = await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, NewRows(2));

        Assert.False(result.IsSuccess);
        Assert.Null(await kit.Databases.GetAsync("db-1"));
        Assert.Single(await kit.StoredNotesAsync());
    }

    [Fact]
    public async Task Cancelling_part_way_through_a_bulk_create_leaves_nothing()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, NewRows(2, "a"))).IsSuccess);
        var before = await CountsAsync(kit);
        var changes = kit.Changes.Count;
        var hints = kit.Hints.Seen.Count;
        using var cts = new CancellationTokenSource();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => kit.Databases.CreateRowsAsync(
            "db-1",
            NewRows(2000, "b"),
            null,
            progress: new SynchronousProgress(done =>
            {
                if (done == 100)
                    cts.Cancel();
            }),
            cancellationToken: cts.Token));

        Assert.Equal(before, await CountsAsync(kit));
        Assert.Equal(changes, kit.Changes.Count);
        Assert.Equal(hints, kit.Hints.Seen.Count);
        Assert.Equal(3, (await kit.IndexAsync()).Count);
    }

    [Fact]
    public async Task Listing_orders_by_key_then_note_id_and_leaves_out_a_trashed_note_and_an_absent_one()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, NewRows(5, "r"))).IsSuccess);
        await kit.ExecAsync("UPDATE DatabaseRows SET SortKey = 'm' WHERE NoteId IN ('r-1', 'r-0', 'r-3')");
        await kit.ExecAsync("UPDATE DatabaseRows SET SortKey = 'a' WHERE NoteId = 'r-4'");
        await kit.ExecAsync("INSERT INTO DatabaseRows (NoteId, DatabaseId, SortKey, UpdatedAt) VALUES ('arrived-early', 'db-1', 'b', '2026-12-02T08:00:00.0000000+00:00')");
        await kit.Notes.CaptureNoteAsync("r-3", "entry-1");

        var listed = await kit.Databases.ListRowsAsync("db-1");

        Assert.Equal(["r-4", "r-2", "r-0", "r-1"], listed.Select(r => r.NoteId));
        Assert.DoesNotContain("r-3", listed.Select(r => r.NoteId));
        Assert.DoesNotContain("arrived-early", listed.Select(r => r.NoteId));
        var arrived = await kit.Databases.GetRowAsync("arrived-early");
        Assert.NotNull(arrived);
        Assert.Null(arrived.CreatedAt);
    }

    [Fact]
    public async Task Updating_with_rows_rewrites_the_cells_of_every_row_in_one_write_and_keeps_their_times()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        var rows = NewRows(3);
        for (var i = 0; i < rows.Count; i++)
        {
            rows[i] = rows[i] with
            {
                Values = new Dictionary<string, CellValue>
                {
                    ["drop"] = new TextCell("text", "x"),
                    ["keep"] = new NumberCell(i),
                },
            };
        }

        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, rows)).IsSuccess);
        var created = kit.Time.GetUtcNow();
        var notices = 0;
        kit.Databases.Committed += (_, _) => notices++;
        kit.Time.Advance(TimeSpan.FromHours(1));

        var updated = await kit.Databases.UpdateWithChangeAsync("db-1", d => new DatabaseRowsChange(
            d with { Title = "Renamed" },
            row => row.Values.ContainsKey("drop") ? row.Values.Where(p => p.Key != "drop").ToDictionary(p => p.Key, p => p.Value) : null));

        Assert.Equal("Renamed", updated!.Title);
        Assert.Equal(1, notices);
        foreach (var row in await kit.Databases.ListRowsAsync("db-1"))
        {
            Assert.Equal(["keep"], row.Values.Keys);
            Assert.Equal(created, row.UpdatedAt);
        }
    }

    [Fact]
    public async Task Updating_with_rows_leaves_rows_alone_when_the_record_change_is_declined_and_returns_null_for_a_missing_database()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        var rows = NewRows(1);
        rows[0] = rows[0] with { Values = new Dictionary<string, CellValue> { ["drop"] = new TextCell("text", "x") } };
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, rows)).IsSuccess);
        var calls = 0;

        var declined = await kit.Databases.UpdateWithChangeAsync("db-1", _ => new DatabaseRowsChange(null, _ => { calls++; return new Dictionary<string, CellValue>(); }));
        var missing = await kit.Databases.UpdateWithChangeAsync("nope", d => new DatabaseRowsChange(d with { Title = "x" }, _ => { calls++; return null; }));

        Assert.NotNull(declined);
        Assert.Null(missing);
        Assert.Equal(0, calls);
        Assert.Contains("drop", (await kit.Databases.GetRowAsync("row-0"))!.Values.Keys);
    }

    [Fact]
    public async Task A_failing_row_callback_rolls_the_record_change_back()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, NewRows(1))).IsSuccess);

        await Assert.ThrowsAsync<InvalidOperationException>(() => kit.Databases.UpdateWithChangeAsync("db-1", d => new DatabaseRowsChange(
            d with { Title = "Renamed" },
            _ => throw new InvalidOperationException("boom"))));

        Assert.Equal("Tasks", (await kit.Databases.GetAsync("db-1"))!.Title);
    }

    [Fact]
    public async Task A_row_changes_its_time_only_when_its_values_change()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, NewRows(2))).IsSuccess);
        var created = kit.Time.GetUtcNow();

        kit.Time.Advance(TimeSpan.FromHours(1));
        var moved = await kit.Databases.UpdateRowAsync("row-0", r => r with { SortKey = SortKeys.Between(null, r.SortKey) });
        var withExtra = await kit.Databases.UpdateRowAsync("row-0", r => r with { Extra = DatabaseSchemaCodec.DecodeExtra("""{"newer":1}""") });
        var unchanged = await kit.Databases.UpdateRowAsync("row-0", r => r with { });
        var declined = await kit.Databases.UpdateRowAsync("row-0", _ => null);

        Assert.All(new[] { moved, withExtra, unchanged, declined }, r => Assert.Equal(created, r!.UpdatedAt));
        Assert.Equal(created, (await kit.Databases.GetRowAsync("row-0"))!.UpdatedAt);

        kit.Time.Advance(TimeSpan.FromHours(1));
        var edited = await kit.Databases.UpdateRowAsync("row-0", r => r with { Values = new Dictionary<string, CellValue> { ["t"] = new TextCell("text", "hi") } });

        Assert.Equal(created.AddHours(2), edited!.UpdatedAt);
        Assert.Equal(created.AddHours(2), (await kit.Databases.GetRowAsync("row-0"))!.UpdatedAt);
        Assert.Null(await kit.Databases.UpdateRowAsync("nope", r => r));
        Assert.Equal("""{"newer":1}""", await kit.TextAsync("SELECT ExtraJson FROM DatabaseRows WHERE NoteId = 'row-0'"));
    }

    [Fact]
    public async Task A_row_update_cannot_move_a_row_to_another_note_or_database_or_use_a_bad_key()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, NewRows(1))).IsSuccess);

        var updated = await kit.Databases.UpdateRowAsync("row-0", r => r with { NoteId = "other", DatabaseId = "db-2", Title = "Renamed" });

        Assert.Equal("row-0", updated!.NoteId);
        Assert.Equal("db-1", updated.DatabaseId);
        Assert.Equal("Renamed", (await kit.Databases.GetRowAsync("row-0"))!.Title);
        Assert.Null(await kit.Databases.GetRowAsync("other"));
        await Assert.ThrowsAsync<ArgumentException>(() => kit.Databases.UpdateRowAsync("row-0", r => r with { SortKey = "A0" }));
    }

    [Fact]
    public async Task A_database_changes_its_time_on_any_change_and_not_on_a_no_op()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, [])).IsSuccess);
        var created = kit.Time.GetUtcNow();

        kit.Time.Advance(TimeSpan.FromHours(1));
        var same = await kit.Databases.UpdateAsync("db-1", d => d with { });
        var declined = await kit.Databases.UpdateAsync("db-1", _ => null);
        Assert.Equal(created, same!.UpdatedAt);
        Assert.Equal(created, declined!.UpdatedAt);

        var renamed = await kit.Databases.UpdateAsync("db-1", d => d with { Title = "New", Id = "tampered", CreatedAt = default, UpdatedAt = default });

        Assert.Equal("db-1", renamed!.Id);
        Assert.Equal(created, renamed.CreatedAt);
        Assert.Equal(created.AddHours(1), renamed.UpdatedAt);
        var reread = (await kit.Databases.GetAsync("db-1"))!;
        Assert.Equal((renamed.Title, renamed.UpdatedAt, renamed.CreatedAt), (reread.Title, reread.UpdatedAt, reread.CreatedAt));
        Assert.Null(await kit.Databases.UpdateAsync("nope", d => d));
    }

    private const string StoredProperties = """[ {"id":"title","type":"title", "future":{"a":1}}, {"id":"bad","config":[]}, {"id":"p1111111","type":"relation","config":{"target":"x","options":[{"id":"o1111111","name":"A","later":1},{"name":"no id"}]}} ]""";

    private const string StoredViews = """[{"id":"v1111111","group":null,"ownerBlockId":null,"zoom":{"a":1},"filters":[{"id":"f1111111","extra":true},{"condition":"no id"}]},{"id":"v2222222","layout":3}]""";

    private static async Task SeedStoredDatabaseAsync(NoteStoreKit kit)
    {
        await kit.Notes.PutAsync(NewNote("host"));
        await kit.Databases.InitializeAsync();
        await kit.ExecAsync(
            "INSERT INTO Databases (Id, HostNoteId, Placement, Title, PropertiesJson, ViewsJson, CreatedAt, UpdatedAt, ExtraJson) VALUES ('db-1', 'host', 'page', 'T', $p, $v, '2026-12-01T00:00:00.0000000+00:00', '2026-12-01T00:00:00.0000000+00:00', $e)",
            ("$p", StoredProperties), ("$v", StoredViews), ("$e", """{"newerField":{"a":[1,2]}}"""));
        await kit.ExecAsync(
            "INSERT INTO DatabaseRows (NoteId, DatabaseId, SortKey, ValuesJson, UpdatedAt, ExtraJson, Title, CreatedAt, ModifiedAt) VALUES ('row-1', 'db-1', 'k1', $v, '2026-12-01T00:00:00.0000000+00:00', $e, 'Row', '2026-12-01T00:00:00.0000000+00:00', '2026-12-01T00:00:00.0000000+00:00')",
            ("$v", """{ "a":{"t":"text","v":"x","future":1}, "b":{"t":"formula","v":{"e":1.50}}, "c":{"t":"number","v":1.0} }"""), ("$e", """{"newerRowField":true}"""));
    }

    [Fact]
    public async Task A_database_update_that_touches_one_column_leaves_the_others_byte_for_byte_and_keeps_unknown_content()
    {
        await using var kit = new NoteStoreKit();
        await SeedStoredDatabaseAsync(kit);

        await kit.Databases.UpdateAsync("db-1", d => d with { Title = "Renamed" });

        Assert.Equal(StoredProperties, await kit.TextAsync("SELECT PropertiesJson FROM Databases"));
        Assert.Equal(StoredViews, await kit.TextAsync("SELECT ViewsJson FROM Databases"));
        Assert.Equal("""{"newerField":{"a":[1,2]}}""", await kit.TextAsync("SELECT ExtraJson FROM Databases"));
    }

    [Fact]
    public async Task A_database_update_that_edits_a_property_keeps_unknown_keys_and_raw_elements()
    {
        await using var kit = new NoteStoreKit();
        await SeedStoredDatabaseAsync(kit);

        await kit.Databases.UpdateAsync("db-1", d => d with
        {
            Properties = [.. d.Properties.Select(p => p.Item is { Id: "title" } t ? Element<DatabaseProperty>.Of(t with { Name = "Name" }) : p)],
            Extra = new Dictionary<string, JsonElement>(d.Extra!) { ["another"] = JsonDocument.Parse("1").RootElement.Clone() },
        });

        var properties = await kit.TextAsync("SELECT PropertiesJson FROM Databases");
        var back = DatabaseSchemaCodec.DecodeProperties(properties);
        Assert.Equal("Name", back[0].Item!.Name);
        Assert.Equal(JsonValueKind.Object, back[0].Item!.Extra!["future"].ValueKind);
        Assert.True(back[1].IsRaw);
        Assert.Equal("""{"id":"bad","config":[]}""", back[1].Raw!.Value.GetRawText());
        Assert.Equal("relation", back[2].Item!.Type);
        Assert.True(back[2].Item!.Config!.Options![1].IsRaw);
        Assert.Equal(StoredViews, await kit.TextAsync("SELECT ViewsJson FROM Databases"));
        var extra = await kit.TextAsync("SELECT ExtraJson FROM Databases");
        Assert.Equal("""{"another":1,"newerField":{"a":[1,2]}}""", extra);
    }

    [Fact]
    public async Task A_row_update_keeps_unknown_cells_unknown_keys_and_extra_fields()
    {
        await using var kit = new NoteStoreKit();
        await SeedStoredDatabaseAsync(kit);

        await kit.Databases.UpdateRowAsync("row-1", r => r with { Title = "Copy only" });
        Assert.Equal("""{ "a":{"t":"text","v":"x","future":1}, "b":{"t":"formula","v":{"e":1.50}}, "c":{"t":"number","v":1.0} }""", await kit.TextAsync("SELECT ValuesJson FROM DatabaseRows"));

        await kit.Databases.UpdateRowAsync("row-1", r => r with { Values = new Dictionary<string, CellValue>(r.Values) { ["d"] = new CheckCell(true) } });

        var values = CellValueCodec.DecodeValues(await kit.TextAsync("SELECT ValuesJson FROM DatabaseRows"));
        Assert.Equal(4, values.Count);
        Assert.IsType<RawCell>(values["b"]);
        Assert.Equal("""{"t":"formula","v":{"e":1.50}}""", CellValueCodec.Encode(values["b"]));
        Assert.Equal(JsonValueKind.Number, values["a"].Extra!["future"].ValueKind);
        Assert.Equal("""{"newerRowField":true}""", await kit.TextAsync("SELECT ExtraJson FROM DatabaseRows"));
    }

    [Fact]
    public async Task A_row_update_clears_an_empty_cell_and_keeps_an_untouched_stored_one()
    {
        await using var kit = new NoteStoreKit();
        await SeedStoredDatabaseAsync(kit);
        await kit.ExecAsync("UPDATE DatabaseRows SET ValuesJson = $v", ("$v", """{"a":{"t":"text","v":""},"b":{"t":"formula","v":1},"c":{"t":"multi","v":["x"]}}"""));

        await kit.Databases.UpdateRowAsync("row-1", r => r with
        {
            Values = new Dictionary<string, CellValue>(r.Values)
            {
                ["c"] = new MultiCell([]),
                ["d"] = new CheckCell(false),
                ["e"] = new TextCell("url", string.Empty),
                ["f"] = new CheckCell(true),
            },
        });

        var values = CellValueCodec.DecodeValues(await kit.TextAsync("SELECT ValuesJson FROM DatabaseRows"));
        Assert.Equal(["a", "b", "f"], values.Keys.Order());
        Assert.Equal("""{"t":"text","v":""}""", CellValueCodec.Encode(values["a"]));

        await kit.Databases.UpdateRowAsync("row-1", r => r with
        {
            Values = new Dictionary<string, CellValue>(r.Values) { ["a"] = new TextCell("text", string.Empty), ["f"] = new CheckCell(false) },
        });
        Assert.Equal(["a", "b"], CellValueCodec.DecodeValues(await kit.TextAsync("SELECT ValuesJson FROM DatabaseRows")).Keys.Order());
    }

    [Fact]
    public async Task A_row_update_refuses_a_ref_or_raw_cell_that_differs_from_the_stored_one_and_names_the_property()
    {
        await using var kit = new NoteStoreKit();
        await SeedStoredDatabaseAsync(kit);
        await kit.ExecAsync("UPDATE DatabaseRows SET ValuesJson = $v", ("$v", """{"a":{"t":"ref","v":["n1"]},"b":{"t":"formula","v":1}}"""));
        var stored = await kit.TextAsync("SELECT ValuesJson FROM DatabaseRows");

        var refChanged = await Assert.ThrowsAsync<ArgumentException>(() => kit.Databases.UpdateRowAsync("row-1", r => r with
        {
            Values = new Dictionary<string, CellValue>(r.Values) { ["a"] = new RefCell(["n2"]) },
        }));
        var refAdded = await Assert.ThrowsAsync<ArgumentException>(() => kit.Databases.UpdateRowAsync("row-1", r => r with
        {
            Values = new Dictionary<string, CellValue>(r.Values) { ["new-ref"] = new RefCell(["n3"]) },
        }));
        var rawChanged = await Assert.ThrowsAsync<ArgumentException>(() => kit.Databases.UpdateRowAsync("row-1", r => r with
        {
            Values = new Dictionary<string, CellValue>(r.Values) { ["b"] = CellValueCodec.Decode("""{"t":"formula","v":2}""") },
        }));

        var refLeftOut = await Assert.ThrowsAsync<ArgumentException>(() => kit.Databases.UpdateRowAsync("row-1", r => r with
        {
            Values = r.Values.Where(cell => cell.Key != "a").ToDictionary(cell => cell.Key, cell => cell.Value),
        }));
        var rawLeftOut = await Assert.ThrowsAsync<ArgumentException>(() => kit.Databases.UpdateRowAsync("row-1", r => r with
        {
            Values = r.Values.Where(cell => cell.Key != "b").ToDictionary(cell => cell.Key, cell => cell.Value),
        }));
        var refEmptied = await Assert.ThrowsAsync<ArgumentException>(() => kit.Databases.UpdateRowAsync("row-1", r => r with
        {
            Values = new Dictionary<string, CellValue>(r.Values) { ["a"] = new RefCell([]) },
        }));

        Assert.Contains("property a ", refLeftOut.Message);
        Assert.Contains("property b ", rawLeftOut.Message);
        Assert.Contains("property a ", refEmptied.Message);
        Assert.Contains("property a ", refChanged.Message);
        Assert.Contains("new-ref", refAdded.Message);
        Assert.Contains("property b ", rawChanged.Message);
        Assert.DoesNotContain("n2", refChanged.Message);
        Assert.Equal(stored, await kit.TextAsync("SELECT ValuesJson FROM DatabaseRows"));

        var same = await kit.Databases.UpdateRowAsync("row-1", r => r with { Title = "Same cells" });
        Assert.Equal("Same cells", same!.Title);
        Assert.Equal(stored, await kit.TextAsync("SELECT ValuesJson FROM DatabaseRows"));
    }

    [Fact]
    public async Task A_new_row_is_stored_without_its_empty_cells()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        var values = new Dictionary<string, CellValue> { ["a"] = new TextCell("text", string.Empty), ["b"] = new CheckCell(true), ["c"] = new MultiCell([]) };

        var created = await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, [new NewRow(NewNote("r-1"), values)]);

        Assert.True(created.IsSuccess);
        Assert.Equal("""{"b":{"t":"check","v":true}}""", await kit.TextAsync("SELECT ValuesJson FROM DatabaseRows"));
        Assert.Equal("b", Assert.Single(created.Value!.Rows[0].Values.Keys));
    }

    [Fact]
    public async Task A_new_row_with_a_ref_or_raw_cell_is_refused_and_nothing_is_written()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        var withRef = new Dictionary<string, CellValue> { ["a"] = new RefCell(["n1"]) };
        var withRaw = new Dictionary<string, CellValue> { ["b"] = CellValueCodec.Decode("""{"t":"formula","v":1}""") };

        var refused = await Assert.ThrowsAsync<ArgumentException>(() => kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, [new NewRow(NewNote("r-1"), withRef)]));
        await Assert.ThrowsAsync<ArgumentException>(() => kit.Databases.CreateAsync(NewDatabase("host", "db-2"), null, [new NewRow(NewNote("r-2"), withRaw)]));

        Assert.Contains("property a ", refused.Message);
        Assert.Single(kit.Changes);
        Assert.Equal("0", await kit.TextAsync("SELECT COUNT(*) FROM Databases"));
        Assert.Equal("0", await kit.TextAsync("SELECT COUNT(*) FROM DatabaseRows"));
        Assert.Equal(["host"], (await kit.StoredNotesAsync()).Keys);
    }

    [Fact]
    public async Task A_database_row_that_is_not_json_fails_loudly_rather_than_losing_data()
    {
        await using var kit = new NoteStoreKit();
        await SeedStoredDatabaseAsync(kit);
        await kit.ExecAsync("UPDATE DatabaseRows SET ValuesJson = '[1,2]'");

        await Assert.ThrowsAsync<InvalidDataException>(() => kit.Databases.GetRowAsync("row-1"));
        await Assert.ThrowsAsync<InvalidDataException>(() => kit.Databases.UpdateRowAsync("row-1", r => r with { Title = "x" }));
        Assert.Equal("[1,2]", await kit.TextAsync("SELECT ValuesJson FROM DatabaseRows"));
    }

    [Fact]
    public async Task Keys_and_note_ids_order_ordinally_under_a_culture_that_sorts_aa_after_z()
    {
        var norwegian = new CultureInfo("nb-NO");
        var culture = CultureInfo.CurrentCulture;
        var uiCulture = CultureInfo.CurrentUICulture;
        CultureInfo.CurrentCulture = norwegian;
        CultureInfo.CurrentUICulture = norwegian;
        try
        {
            Assert.True(StringComparer.Create(norwegian, false).Compare("aa1", "z1") > 0);

            await using var kit = new NoteStoreKit();
            await kit.Notes.PutAsync(NoteStoreKit.NewNote("host"));
            var rows = new[] { "first", "last", "aa-tie", "z-tie" }.Select(id => new NewRow(NoteStoreKit.NewNote(id))).ToList();
            Assert.True((await kit.Databases.CreateAsync(NoteStoreKit.NewDatabase("host", "db-1"), null, rows)).IsSuccess);
            await kit.ExecAsync("UPDATE DatabaseRows SET SortKey = 'aa1' WHERE NoteId = 'first'");
            await kit.ExecAsync("UPDATE DatabaseRows SET SortKey = 'z1' WHERE NoteId = 'last'");
            await kit.ExecAsync("UPDATE DatabaseRows SET SortKey = 'k1' WHERE NoteId IN ('aa-tie', 'z-tie')");

            Assert.Equal(["first", "aa-tie", "z-tie", "last"], (await kit.Databases.ListRowsAsync("db-1")).Select(r => r.NoteId));

            var added = await kit.Databases.CreateRowsAsync("db-1", NoteStoreKit.NewRows(3, "new"), "first");
            Assert.True(added.IsSuccess, added.ErrorMessage);
            Assert.All(added.Value!, r => Assert.True(
                string.CompareOrdinal("aa1", r.SortKey) < 0 && string.CompareOrdinal(r.SortKey, "z1") < 0, r.SortKey));
            Assert.Equal(
                ["first", "new-0", "new-1", "new-2", "aa-tie", "z-tie", "last"],
                (await kit.Databases.ListRowsAsync("db-1")).Select(r => r.NoteId));

            var between = SortKeys.Between("aa1", "z1");
            Assert.True(string.CompareOrdinal("aa1", between) < 0 && string.CompareOrdinal(between, "z1") < 0, between);
        }
        finally
        {
            CultureInfo.CurrentCulture = culture;
            CultureInfo.CurrentUICulture = uiCulture;
        }
    }

    [Fact]
    public async Task An_edit_is_stamped_later_than_the_one_before_it_when_the_clock_goes_back()
    {
        await using var kit = new NoteStoreKit();
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), NewNote("host"), NewRows(1))).IsSuccess);
        var created = kit.Time.GetUtcNow();
        kit.Time.Advance(TimeSpan.FromHours(-1));

        var renamed = await kit.Databases.UpdateAsync("db-1", d => d with { Title = "New" });
        var edited = await kit.Databases.UpdateRowAsync("row-0", r => r with { Values = new Dictionary<string, CellValue> { ["t"] = new TextCell("text", "one") } });
        var batch = await kit.Databases.ApplyBatchAsync("db-1", new DatabaseBatch(
            [new BatchWrite("row-0", new Dictionary<string, BatchCell> { ["k3m9x2ab"] = new(new OptionCell("status", "opt11111")) })]));

        Assert.Equal(created.AddTicks(1), renamed!.UpdatedAt);
        Assert.Equal(created.AddTicks(1), edited!.UpdatedAt);
        Assert.Equal(created.AddTicks(2), Assert.Single(batch.Value!.Rows).UpdatedAt);
        Assert.Equal(created.AddTicks(2), (await kit.Databases.GetRowAsync("row-0"))!.UpdatedAt);
    }

    [Fact]
    public async Task New_options_of_a_batch_are_stamped_later_than_the_last_schema_edit_when_the_clock_goes_back()
    {
        await using var kit = new NoteStoreKit();
        var database = NewDatabase("host", "db-1") with { Properties = DatabaseSchemaCodec.DecodeProperties("""[{"id":"sel11111","type":"select","config":{}}]""") };
        Assert.True((await kit.Databases.CreateAsync(database, NewNote("host"), [])).IsSuccess);
        var created = kit.Time.GetUtcNow();
        kit.Time.Advance(TimeSpan.FromHours(-1));

        var batch = await kit.Databases.ApplyBatchAsync("db-1", new DatabaseBatch(
            [],
            NewOptions: new Dictionary<string, IReadOnlyList<BatchNewOption>> { ["sel11111"] = [new BatchNewOption("One", null)] }));

        Assert.Equal(created.AddTicks(1), batch.Value!.Database!.UpdatedAt);
        Assert.Equal(created.AddTicks(1), (await kit.Databases.GetAsync("db-1"))!.UpdatedAt);
    }

    [Fact]
    public async Task A_change_that_could_not_be_read_back_is_not_stored()
    {
        await using var kit = new NoteStoreKit();
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), NewNote("host"), [])).IsSuccess);
        using var nested = JsonDocument.Parse(new string('[', 62) + new string(']', 62));
        var filter = new ViewFilter("flt11111") { Value = nested.RootElement.Clone() };

        await Assert.ThrowsAnyAsync<JsonException>(() => kit.Databases.UpdateAsync("db-1", d => d with
        {
            Views = [Element<DatabaseView>.Of(new DatabaseView("vw111111") { Filters = [Element<ViewFilter>.Of(filter)] })],
        }));

        Assert.Equal("p8w2n5qr", (await kit.Databases.GetAsync("db-1"))!.Views[0].Item!.Id);
    }
}
