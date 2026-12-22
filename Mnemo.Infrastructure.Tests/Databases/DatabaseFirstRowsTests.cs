using Mnemo.Infrastructure.Services.Databases.Export;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>The limited read of a database answers what the whole read does, cut short.</summary>
public sealed class DatabaseFirstRowsTests
{
    private const string ViewId = "p8w2n5qr";

    private static async Task<NoteStoreKit> SeedAsync()
    {
        var kit = new NoteStoreKit();
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), NewNote("host", "Host"), NewRows(12))).IsSuccess);
        return kit;
    }

    private static async Task AssertSameAsync(NoteStoreKit kit, int expectedTotal)
    {
        var record = (await kit.Databases.GetAsync("db-1"))!;
        var all = DatabaseTables.InFirstViewOrder(record, await kit.Databases.ListRowsAsync("db-1"));
        Assert.Equal(expectedTotal, all.Count);
        foreach (var limit in new[] { 1, 3, all.Count, 50 })
        {
            var first = (await kit.Databases.ListFirstRowsAsync("db-1", limit))!;
            Assert.Equal(all.Count, first.Total);
            Assert.Equal(all.Take(limit).Select(row => (row.NoteId, row.SortKey, row.Title)), first.Rows.Select(row => (row.NoteId, row.SortKey, row.Title)));
            Assert.Equal(all.Take(limit).Select(row => row.KeyIn(ViewId)), first.Rows.Select(row => row.KeyIn(ViewId)));
        }
    }

    [Fact]
    public async Task The_first_rows_match_the_whole_list_with_placed_held_and_missing_rows()
    {
        await using var kit = await SeedAsync();
        await AssertSameAsync(kit, 12);

        Assert.True((await kit.Databases.PlaceRowAsync("row-9", ViewId, null, "row-0")).IsSuccess);
        Assert.True((await kit.Databases.PlaceRowAsync("row-1", ViewId, "row-10", null)).IsSuccess);
        await AssertSameAsync(kit, 12);
        Assert.Equal("row-9", (await kit.Databases.ListFirstRowsAsync("db-1", 1))!.Rows[0].NoteId);

        await kit.Notes.CaptureNoteAsync("row-9", "e1");
        await kit.Notes.CaptureNoteAsync("row-2", "e2");
        await AssertSameAsync(kit, 10);

        // A row whose note is not on this device.
        await kit.ExecAsync("UPDATE DatabaseRows SET CreatedAt = NULL WHERE NoteId = 'row-3'");
        await AssertSameAsync(kit, 9);

        await kit.Notes.RestoreNoteAsync("e1");
        await AssertSameAsync(kit, 10);
    }

    [Fact]
    public async Task A_missing_database_has_no_first_rows()
    {
        await using var kit = await SeedAsync();

        Assert.Null(await kit.Databases.ListFirstRowsAsync("nope", 5));
    }
}
