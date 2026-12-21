using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

public sealed class DatabaseRowPlacementTests
{
    private static async Task<NoteStoreKit> KitWithRowsAsync(int count = 3)
    {
        var kit = new NoteStoreKit();
        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), NewNote("host"), NewRows(count));
        Assert.True(created.IsSuccess, created.ErrorMessage);
        return kit;
    }

    /// <summary>The one view of the databases these tests make.</summary>
    private const string View = "p8w2n5qr";

    private static async Task<string[]> OrderAsync(NoteStoreKit kit, string databaseId = "db-1") =>
        [.. (await kit.Databases.ListRowsAsync(databaseId)).OrderBy(r => r.KeyIn(View), StringComparer.Ordinal).ThenBy(r => r.NoteId, StringComparer.Ordinal).Select(r => r.NoteId)];

    private static NewRow One(string id) => new(NewNote(id));

    // ---- CreateRowsAsync failure kinds ----------------------------------------------------------

    [Fact]
    public async Task Creating_rows_reports_each_refusal_with_its_kind_and_writes_nothing()
    {
        await using var kit = await KitWithRowsAsync();
        await kit.Databases.CreateAsync(NewDatabase("host", "db-2"), null, [One("other-0")]);

        var missing = await kit.Databases.CreateRowsAsync("nope", [One("n1")], null);
        var neighbour = await kit.Databases.CreateRowsAsync("db-1", [One("n2")], "other-0");
        var neighbourBefore = await kit.Databases.CreateRowsAsync("db-1", [One("n3")], null, "ghost");
        var order = await kit.Databases.CreateRowsAsync("db-1", [One("n4")], "row-2", "row-1");
        var same = await kit.Databases.CreateRowsAsync("db-1", [One("n5")], "row-1", "row-1");
        var taken = await kit.Databases.CreateRowsAsync("db-1", [new NewRow(NewNote("row-0"))], null);

        Assert.Equal(DatabaseFailureKind.DatabaseMissing, missing.Failure!.Kind);
        Assert.Equal(DatabaseFailureKind.NeighbourNotInDatabase, neighbour.Failure!.Kind);
        Assert.Equal(DatabaseFailureKind.NeighbourNotInDatabase, neighbourBefore.Failure!.Kind);
        Assert.Equal(DatabaseFailureKind.NeighboursOutOfOrder, order.Failure!.Kind);
        Assert.Equal(DatabaseFailureKind.NeighboursOutOfOrder, same.Failure!.Kind);
        Assert.Equal(DatabaseFailureKind.RowTaken, taken.Failure!.Kind);
        Assert.All(new[] { missing, neighbour, neighbourBefore, order, same, taken }, r => Assert.False(string.IsNullOrWhiteSpace(r.ErrorMessage)));
        Assert.Equal(["row-0", "row-1", "row-2"], await OrderAsync(kit));
        Assert.DoesNotContain("n2", (await kit.StoredNotesAsync()).Keys);
    }

    [Fact]
    public async Task Creating_rows_in_a_database_whose_host_is_held_is_refused_as_host_unavailable()
    {
        await using var kit = await KitWithRowsAsync();
        await kit.Notes.CaptureNoteAsync("host", "entry-1");

        var result = await kit.Databases.CreateRowsAsync("db-1", [One("n1")], null);

        Assert.Equal(DatabaseFailureKind.HostUnavailable, result.Failure!.Kind);
    }

    [Fact]
    public async Task Rows_go_after_before_between_or_at_the_end()
    {
        await using var kit = await KitWithRowsAsync();

        Assert.True((await kit.Databases.CreateRowsAsync("db-1", [One("a")], "row-0")).IsSuccess);
        Assert.True((await kit.Databases.CreateRowsAsync("db-1", [One("b")], null, "row-0")).IsSuccess);
        Assert.True((await kit.Databases.CreateRowsAsync("db-1", [One("c")], "row-1", "row-2")).IsSuccess);
        Assert.True((await kit.Databases.CreateRowsAsync("db-1", [One("d"), One("e")], null)).IsSuccess);

        Assert.Equal(["b", "row-0", "a", "row-1", "c", "row-2", "d", "e"], await OrderAsync(kit));
    }

    [Fact]
    public async Task Several_new_rows_keep_their_order_inside_one_slot()
    {
        await using var kit = await KitWithRowsAsync();

        Assert.True((await kit.Databases.CreateRowsAsync("db-1", [One("a"), One("b"), One("c")], "row-0", "row-1")).IsSuccess);

        Assert.Equal(["row-0", "a", "b", "c", "row-1", "row-2"], await OrderAsync(kit));
    }

    // ---- PlaceRowAsync --------------------------------------------------------------------------

    [Fact]
    public async Task Moving_a_row_mints_a_key_between_the_neighbours_and_leaves_the_edit_stamp()
    {
        await using var kit = await KitWithRowsAsync();
        var before = (await kit.Databases.GetRowAsync("row-0"))!;
        var rows = await kit.Databases.ListRowsAsync("db-1");
        kit.Time.UtcNow = kit.Time.UtcNow.AddHours(1);

        var result = await kit.Databases.PlaceRowAsync("row-0", View, "row-1", "row-2");

        Assert.True(result.IsSuccess, result.ErrorMessage);
        var moved = result.Value!.Row.KeyIn(View);
        Assert.True(string.CompareOrdinal(rows[1].SortKey, moved) < 0);
        Assert.True(string.CompareOrdinal(moved, rows[2].SortKey) < 0);
        Assert.Equal(["row-1", "row-0", "row-2"], await OrderAsync(kit));
        var stored = (await kit.Databases.GetRowAsync("row-0"))!;
        Assert.Equal(moved, stored.KeyIn(View));
        Assert.Equal(before.SortKey, stored.SortKey);
        Assert.Equal(before.UpdatedAt, stored.UpdatedAt);
        Assert.Equal(before.Values, stored.Values);
    }

    [Fact]
    public async Task Moving_with_one_neighbour_or_none_goes_to_the_far_side_without_counting_the_row_itself()
    {
        await using var kit = await KitWithRowsAsync();

        Assert.True((await kit.Databases.PlaceRowAsync("row-2", View, null, "row-0")).IsSuccess);
        Assert.Equal(["row-2", "row-0", "row-1"], await OrderAsync(kit));

        Assert.True((await kit.Databases.PlaceRowAsync("row-2", View, "row-0", null)).IsSuccess);
        Assert.Equal(["row-0", "row-2", "row-1"], await OrderAsync(kit));

        Assert.True((await kit.Databases.PlaceRowAsync("row-0", View, null, null)).IsSuccess);
        Assert.Equal(["row-2", "row-1", "row-0"], await OrderAsync(kit));

        Assert.True((await kit.Databases.PlaceRowAsync("row-0", View, "row-2", null)).IsSuccess);
        Assert.Equal(["row-2", "row-0", "row-1"], await OrderAsync(kit));
    }

    [Fact]
    public async Task Moving_a_row_reports_each_refusal_with_its_kind_and_changes_nothing()
    {
        await using var kit = await KitWithRowsAsync();
        await kit.Databases.CreateAsync(NewDatabase("host", "db-2"), null, [One("other-0")]);
        var keys = (await kit.Databases.ListRowsAsync("db-1")).Select(r => r.KeyIn(View)).ToList();

        var missing = await kit.Databases.PlaceRowAsync("ghost", View, null, null);
        var elsewhere = await kit.Databases.PlaceRowAsync("row-0", View, "other-0", null);
        var unknown = await kit.Databases.PlaceRowAsync("row-0", View, null, "ghost");
        var order = await kit.Databases.PlaceRowAsync("row-0", View, "row-2", "row-1");
        var itself = await kit.Databases.PlaceRowAsync("row-0", View, "row-0", null);
        var itselfBefore = await kit.Databases.PlaceRowAsync("row-0", View, null, "row-0");

        Assert.Equal(DatabaseFailureKind.RowMissing, missing.Failure!.Kind);
        Assert.Equal(DatabaseFailureKind.NeighbourNotInDatabase, elsewhere.Failure!.Kind);
        Assert.Equal(DatabaseFailureKind.NeighbourNotInDatabase, unknown.Failure!.Kind);
        Assert.Equal(DatabaseFailureKind.NeighboursOutOfOrder, order.Failure!.Kind);
        Assert.Equal(DatabaseFailureKind.NeighboursOutOfOrder, itself.Failure!.Kind);
        Assert.Equal(DatabaseFailureKind.NeighboursOutOfOrder, itselfBefore.Failure!.Kind);
        Assert.Equal(keys, (await kit.Databases.ListRowsAsync("db-1")).Select(r => r.KeyIn(View)));
    }

    [Fact]
    public async Task A_neighbour_whose_note_is_held_still_counts_as_a_neighbour()
    {
        await using var kit = await KitWithRowsAsync();
        await kit.Notes.CaptureNoteAsync("row-1", "entry-1");

        var result = await kit.Databases.PlaceRowAsync("row-2", View, "row-0", "row-1");

        Assert.True(result.IsSuccess, result.ErrorMessage);
        Assert.Equal(["row-0", "row-2"], await OrderAsync(kit));
        var stored = await kit.Databases.GetRowAsync("row-1");
        Assert.True(string.CompareOrdinal(result.Value!.Row.KeyIn(View), stored!.KeyIn(View)) < 0);
    }
}
