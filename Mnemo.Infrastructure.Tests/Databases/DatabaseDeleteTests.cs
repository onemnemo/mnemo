using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Notes.Trash;
using Mnemo.Infrastructure.Services.Trash;
using Mnemo.Infrastructure.Tests.Library;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>
/// A database whose block was deleted. It goes to the trash in a page of its own and comes back when the block does.
/// A database also moves out of a trashed page to a live one that shows it. Runs on the real stores with the trash
/// ledger in the same file as in the app.
/// </summary>
public sealed class DatabaseDeleteTests : IAsyncLifetime
{
    private OldLayoutProfile _profile = null!;
    private LibraryStore _library = null!;
    private TrashService _trash = null!;
    private DatabaseStore _databases = null!;

    public async Task InitializeAsync()
    {
        _profile = await OldLayoutProfile.CreateAsync(oldLayout: false);
        _library = new LibraryStore(_profile.Logger, _profile.Path);
        _databases = new DatabaseStore(_profile.Notes, _profile.Logger);
        _trash = new TrashService(
            new TrashStore(_profile.TrashDatabase),
            new TrashSourceRegistry([new NoteTrashSource(_profile.Notes), new LibraryFolderTrashSource(_library, _profile.Notes)]),
            _profile.Logger);
    }

    public async Task DisposeAsync()
    {
        _trash.Dispose();
        await _library.DisposeAsync();
        await _profile.DisposeAsync();
    }

    private static Block Text(string text) => new() { Type = BlockType.Text, Spans = [InlineSpan.Plain(text)] };

    private async Task SeedAsync(string hostId, string databaseId, int rows = 3, string placement = DatabaseNames.PlacementInline, string title = "Tasks", string? folderId = null)
    {
        var host = new Note { NoteId = hostId, Title = "Page", FolderId = folderId, Blocks = [DatabaseBlock(databaseId)] };
        var record = NoteStoreKit.NewDatabase("ignored", databaseId, title) with { Placement = placement };
        var created = await _databases.CreateAsync(record, host, NoteStoreKit.NewRows(rows, databaseId + "-row"));
        Assert.True(created.IsSuccess, created.ErrorMessage);
    }

    private async Task WriteBodyAsync(string noteId, params Block[] blocks)
    {
        var ver = (await NoteAsync(noteId))!.Ver;
        var result = await _profile.Notes.CommitAsync(noteId, blocks, ver, Guid.NewGuid().ToString());
        Assert.Equal(NoteCommitOutcome.Applied, result.Outcome);
    }

    private Task<Note?> NoteAsync(string id) =>
        _profile.Notes.ReadSharedAsync(async (conn, ct) =>
        {
            await using var tx = (Microsoft.Data.Sqlite.SqliteTransaction)await conn.BeginTransactionAsync(ct);
            return await NoteCommitStore.ReadNoteAsync(conn, tx, id, ct);
        });

    private async Task<TrashRestoreOutcome> RestoreAsync(string entryId) =>
        (await _trash.RestoreAsync([entryId])).Single().Outcome;

    private async Task<TrashEntry> DeleteNoteAsync(string noteId) =>
        (await _trash.DeleteAsync([new TrashDeleteRequest(NoteTrashSource.TrashKind, noteId)])).Entries.Single();

    /// <summary>Takes the block out of the page and moves the database to the trash.</summary>
    private async Task<TrashEntry> DeleteDatabaseAsync(string hostId, string databaseId)
    {
        await WriteBodyAsync(hostId);
        var holderId = await _databases.MoveToHolderAsync(databaseId);
        Assert.NotNull(holderId);
        return await DeleteNoteAsync(holderId);
    }

    private Task<string?> HostAsync(string databaseId) =>
        _profile.TextAsync("SELECT HostNoteId FROM Databases WHERE Id = $id;", ("$id", databaseId));

    private Task<long> RowCountAsync(string databaseId) =>
        _profile.CountAsync("SELECT COUNT(*) FROM DatabaseRows WHERE DatabaseId = $id;", ("$id", databaseId));

    private async Task AssertGoneAsync(string noteId)
    {
        Assert.Null(await NoteAsync(noteId));
        Assert.DoesNotContain(noteId, (await _profile.Notes.HeldNoteIdsAsync()).Keys);
        Assert.Equal(0, await _profile.CountAsync("SELECT COUNT(*) FROM TrashEntries WHERE ItemId = $id;", ("$id", noteId)));
    }

    [Fact]
    public async Task A_deleted_database_is_one_trash_entry_with_its_name_and_restores_as_a_page()
    {
        await SeedAsync("host", "db-1");

        var entry = await DeleteDatabaseAsync("host", "db-1");

        Assert.Equal("Tasks", entry.Title);
        Assert.False(await _databases.IsLiveAsync("db-1"));
        Assert.Equal(3, await RowCountAsync("db-1"));

        Assert.Equal(TrashRestoreOutcome.Restored, await RestoreAsync(entry.Id));

        Assert.True(await _databases.IsLiveAsync("db-1"));
        Assert.Equal(entry.ItemId, await HostAsync("db-1"));
        Assert.Equal(["Row 0", "Row 1", "Row 2"], (await _databases.ListRowsAsync("db-1")).Select(row => row.Title));
    }

    [Fact]
    public async Task A_deleted_page_database_takes_the_name_of_its_page()
    {
        await SeedAsync("host", "db-1", placement: DatabaseNames.PlacementPage, title: string.Empty);

        Assert.Equal("Page", (await DeleteDatabaseAsync("host", "db-1")).Title);
    }

    [Fact]
    public async Task Purging_a_deleted_database_destroys_it_with_its_rows_and_leaves_its_old_page()
    {
        await SeedAsync("host", "db-1");
        var entry = await DeleteDatabaseAsync("host", "db-1");

        Assert.True((await _trash.PurgeAsync(entry.Id)).Purged);

        Assert.Null(await _databases.GetAsync("db-1"));
        Assert.Equal(0, await RowCountAsync("db-1"));
        Assert.Null(await NoteAsync("db-1-row-0"));
        Assert.NotNull(await NoteAsync("host"));
    }

    [Fact]
    public async Task A_deleted_database_outlives_the_page_it_was_deleted_from()
    {
        await SeedAsync("host", "db-1");
        var entry = await DeleteDatabaseAsync("host", "db-1");

        Assert.True((await _trash.PurgeAsync((await DeleteNoteAsync("host")).Id)).Purged);
        Assert.Equal(TrashRestoreOutcome.Restored, await RestoreAsync(entry.Id));

        Assert.True(await _databases.IsLiveAsync("db-1"));
        Assert.Equal(3, (await _databases.ListRowsAsync("db-1")).Count);
        Assert.NotNull(await NoteAsync("db-1-row-0"));
    }

    [Fact]
    public async Task A_database_still_in_its_page_is_left_alone()
    {
        await SeedAsync("host", "db-1");

        Assert.Null(await _databases.MoveToHolderAsync("db-1"));
        Assert.Null(await _databases.MoveToHolderAsync("missing"));

        Assert.Equal("host", await HostAsync("db-1"));
    }

    [Fact]
    public async Task A_database_its_page_still_shows_is_left_alone_when_the_stored_flag_is_wrong()
    {
        await SeedAsync("host", "db-1");
        await _profile.ExecAsync("UPDATE Databases SET InHostBody = 0;");

        Assert.Null(await _databases.MoveToHolderAsync("db-1"));

        Assert.Equal("host", await HostAsync("db-1"));
    }

    [Fact]
    public async Task A_database_whose_page_is_already_in_the_trash_goes_with_the_page()
    {
        await SeedAsync("host", "db-1");
        await DeleteNoteAsync("host");

        Assert.Null(await _databases.MoveToHolderAsync("db-1"));
    }

    [Theory]
    [InlineData("nothing", false)]
    [InlineData("text", true)]
    [InlineData("emoji", true)]
    [InlineData("cover", true)]
    [InlineData("tags", true)]
    public async Task A_database_nothing_was_put_in_is_not_kept(string inRow, bool kept)
    {
        var record = NoteStoreKit.NewDatabase("ignored", "db-1", string.Empty) with
        {
            Properties = DatabaseSchemaCodec.DecodeProperties("""[{"id":"title","name":"Name","type":"title","config":{}}]"""),
        };
        var row = new Note
        {
            NoteId = "row",
            Title = " ",
            Blocks = inRow == "text" ? [Text("typed")] : [],
            Emoji = inRow == "emoji" ? "📌" : null,
            Cover = inRow == "cover" ? "color:blue" : null,
            Tags = inRow == "tags" ? ["later"] : [],
        };
        var created = await _databases.CreateAsync(record, new Note { NoteId = "host", Title = "Page", Blocks = [DatabaseBlock("db-1")] }, [new NewRow(row)]);
        Assert.True(created.IsSuccess, created.ErrorMessage);
        await WriteBodyAsync("host");

        Assert.Equal(kept, await _databases.MoveToHolderAsync("db-1") is not null);
    }

    [Fact]
    public async Task Only_databases_with_no_block_and_made_before_the_time_are_listed_as_dropped()
    {
        await SeedAsync("a", "db-a");
        await SeedAsync("b", "db-b");
        await WriteBodyAsync("a");

        Assert.Equal(["db-a"], await _databases.ListDroppedAsync(DateTimeOffset.UtcNow.AddMinutes(1)));
        Assert.Empty(await _databases.ListDroppedAsync(DateTimeOffset.UtcNow.AddDays(-1)));

        await DeleteNoteAsync((await _databases.MoveToHolderAsync("db-a"))!);
        Assert.Empty(await _databases.ListDroppedAsync(DateTimeOffset.UtcNow.AddMinutes(1)));
    }

    [Theory]
    [InlineData(DatabaseNames.PlacementInline, "Tasks")]
    [InlineData(DatabaseNames.PlacementPage, "")]
    public async Task Putting_the_block_back_gives_back_the_same_database_and_clears_the_trash(string placement, string title)
    {
        await SeedAsync("host", "db-1", placement: placement, title: title);
        var before = await _databases.GetAsync("db-1");
        var entry = await DeleteDatabaseAsync("host", "db-1");

        await WriteBodyAsync("host", DatabaseBlock("db-1"));

        var after = await _databases.GetAsync("db-1");
        Assert.True(await _databases.IsLiveAsync("db-1"));
        Assert.Equal("host", after!.HostNoteId);
        Assert.Equal(before!.Placement, after.Placement);
        Assert.Equal(before.Title, after.Title);
        Assert.Equal(3, (await _databases.ListRowsAsync("db-1")).Count);
        await AssertGoneAsync(entry.ItemId);
        Assert.Equal(0, await _trash.CountAsync());
    }

    [Fact]
    public async Task Pasting_the_block_of_a_deleted_page_database_among_text_keeps_its_name()
    {
        await SeedAsync("host", "db-1", placement: DatabaseNames.PlacementPage, title: string.Empty);
        await DeleteDatabaseAsync("host", "db-1");
        await _profile.NoteAsync("other", "Other", null);

        await WriteBodyAsync("other", Text("Before"), DatabaseBlock("db-1"));

        var moved = await _databases.GetAsync("db-1");
        Assert.Equal("other", moved!.HostNoteId);
        Assert.Equal(DatabaseNames.PlacementInline, moved.Placement);
        Assert.Equal("Page", moved.Title);
    }

    [Fact]
    public async Task A_holder_the_user_restored_and_wrote_in_is_not_destroyed_when_its_database_moves()
    {
        await SeedAsync("host", "db-1");
        var entry = await DeleteDatabaseAsync("host", "db-1");
        await RestoreAsync(entry.Id);
        await WriteBodyAsync(entry.ItemId, DatabaseBlock("db-1"), Text("Mine"));
        await DeleteNoteAsync(entry.ItemId);

        await WriteBodyAsync("host", DatabaseBlock("db-1"));

        Assert.Equal("host", await HostAsync("db-1"));
        Assert.NotNull(await NoteAsync(entry.ItemId));
        Assert.Equal(1, await _trash.CountAsync());
    }

    [Fact]
    public async Task A_holder_that_hosts_another_database_is_not_destroyed_with_it()
    {
        await SeedAsync("host", "db-1");
        var entry = await DeleteDatabaseAsync("host", "db-1");
        await RestoreAsync(entry.Id);
        await SeedAsync("host-2", "db-2");
        await WriteBodyAsync("host-2");
        await WriteBodyAsync(entry.ItemId, DatabaseBlock("db-1"), DatabaseBlock("db-2"));
        await WriteBodyAsync(entry.ItemId, DatabaseBlock("db-1"));
        Assert.Equal(entry.ItemId, await HostAsync("db-2"));
        await DeleteNoteAsync(entry.ItemId);

        await WriteBodyAsync("host", DatabaseBlock("db-1"));

        Assert.Equal("host", await HostAsync("db-1"));
        Assert.NotNull(await _databases.GetAsync("db-2"));
        Assert.Equal(3, await RowCountAsync("db-2"));
    }

    [Fact]
    public async Task A_page_database_put_back_among_text_on_its_own_page_is_still_named_by_the_page()
    {
        await SeedAsync("host", "db-1", placement: DatabaseNames.PlacementPage, title: string.Empty);
        await WriteBodyAsync("host", Text("Before"), DatabaseBlock("db-1"));
        await WriteBodyAsync("host", Text("Before"));
        await DeleteNoteAsync((await _databases.MoveToHolderAsync("db-1"))!);

        await WriteBodyAsync("host", Text("Before"), DatabaseBlock("db-1"));

        var back = await _databases.GetAsync("db-1");
        Assert.Equal("host", back!.HostNoteId);
        Assert.Equal(DatabaseNames.PlacementPage, back.Placement);
        Assert.Equal(string.Empty, back.Title);
        Assert.Equal(0, await _trash.CountAsync());
    }

    [Fact]
    public async Task A_folder_entry_that_holds_a_holder_survives_the_holder()
    {
        var folder = (await new LibraryFolderService(_library).CreateAsync("Work", null)).Value!.Id;
        await SeedAsync("host", "db-1", folderId: folder);
        var entry = await DeleteDatabaseAsync("host", "db-1");
        await RestoreAsync(entry.Id);
        await _profile.NoteAsync("other", "Other", null);
        await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, folder)]);

        await WriteBodyAsync("other", DatabaseBlock("db-1"));

        Assert.Equal("other", await HostAsync("db-1"));
        Assert.Null(await NoteAsync(entry.ItemId));
        Assert.Equal(1, await _trash.CountAsync());
        Assert.NotNull(await NoteAsync("host"));
    }

    [Fact]
    public async Task Trashing_a_page_hands_its_database_to_a_live_page_that_shows_it_too()
    {
        await SeedAsync("host", "db-1", placement: DatabaseNames.PlacementPage, title: string.Empty);
        await _profile.NoteAsync("copy", "Copy", null);
        await WriteBodyAsync("copy", Text("Before"), DatabaseBlock("db-1"));
        Assert.Equal("host", await HostAsync("db-1"));

        var entry = await DeleteNoteAsync("host");

        Assert.Equal("copy", await HostAsync("db-1"));
        Assert.True(await _databases.IsLiveAsync("db-1"));
        Assert.Equal("Page", (await _databases.GetAsync("db-1"))!.Title);
        var added = await _databases.CreateRowsAsync("db-1", [new NewRow(new Note { NoteId = "new", Title = "New" })], afterRowId: null, beforeRowId: null);
        Assert.True(added.IsSuccess, added.ErrorMessage);

        await _trash.PurgeAsync(entry.Id);
        Assert.Equal(4, (await _databases.ListRowsAsync("db-1")).Count);
    }

    [Fact]
    public async Task Trashing_a_folder_hands_a_database_to_a_page_outside_it_only()
    {
        var folder = (await new LibraryFolderService(_library).CreateAsync("Work", null)).Value!.Id;
        await SeedAsync("host", "db-1", folderId: folder);
        await SeedAsync("host-2", "db-2", folderId: folder);
        await _profile.NoteAsync("inside", "Inside", folder);
        await _profile.NoteAsync("outside", "Outside", null);
        await WriteBodyAsync("inside", DatabaseBlock("db-1"), DatabaseBlock("db-2"));
        await WriteBodyAsync("outside", DatabaseBlock("db-1"));

        await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, folder)]);

        Assert.Equal("outside", await HostAsync("db-1"));
        Assert.Equal("host-2", await HostAsync("db-2"));
        Assert.False(await _databases.IsLiveAsync("db-2"));
    }

    [Fact]
    public async Task Restoring_a_page_takes_back_a_database_that_is_still_in_the_trash()
    {
        await SeedAsync("host", "db-1");
        await _profile.NoteAsync("copy", "Copy", null);
        await WriteBodyAsync("copy", DatabaseBlock("db-1"));
        var copy = await DeleteNoteAsync("copy");
        var entry = await DeleteDatabaseAsync("host", "db-1");

        await RestoreAsync(copy.Id);

        Assert.Equal("copy", await HostAsync("db-1"));
        Assert.True(await _databases.IsLiveAsync("db-1"));
        await AssertGoneAsync(entry.ItemId);
    }

    private async Task SeedBlankAsync(params Block[] body)
    {
        var record = NoteStoreKit.NewDatabase("ignored", "db-1", string.Empty) with
        {
            Placement = DatabaseNames.PlacementInline,
            Properties = DatabaseSchemaCodec.DecodeProperties("""[{"id":"title","name":"Name","type":"title","config":{}}]"""),
        };
        var created = await _databases.CreateAsync(record, new Note { NoteId = "host", Title = "Page", Blocks = [.. body] }, [new NewRow(new Note { NoteId = "row", Title = string.Empty })]);
        Assert.True(created.IsSuccess, created.ErrorMessage);
    }

    private static DateTimeOffset Later => DateTimeOffset.UtcNow.AddMinutes(1);

    [Fact]
    public async Task A_dropped_database_with_no_content_is_removed_with_its_row_notes()
    {
        await SeedBlankAsync(DatabaseBlock("db-1"));
        await WriteBodyAsync("host", Text("Mine"));

        Assert.True(await _databases.RemoveBlankAsync("db-1", Later));

        Assert.Null(await _databases.GetAsync("db-1"));
        Assert.Equal(0, await RowCountAsync("db-1"));
        Assert.Null(await NoteAsync("row"));
        Assert.NotNull(await NoteAsync("host"));
        Assert.False(await _databases.AnyExistAsync());
        Assert.False(await _databases.RemoveBlankAsync("db-1", Later));
    }

    [Fact]
    public async Task A_database_with_no_content_stays_while_a_page_has_its_block()
    {
        await SeedBlankAsync(DatabaseBlock("db-1"));
        Assert.False(await _databases.RemoveBlankAsync("db-1", Later));

        await _profile.NoteAsync("copy", "Copy", null);
        await WriteBodyAsync("copy", DatabaseBlock("db-1"));
        await DeleteNoteAsync("copy");
        await WriteBodyAsync("host");
        Assert.False(await _databases.RemoveBlankAsync("db-1", Later));

        await _profile.ExecAsync("UPDATE Storage SET Value = '{\"Blocks\":\"db-1' WHERE Key = 'note_copy';");
        Assert.False(await _databases.RemoveBlankAsync("db-1", Later));
        Assert.NotNull(await _databases.GetAsync("db-1"));
    }

    [Fact]
    public async Task A_database_with_no_content_stays_when_its_page_was_changed_since()
    {
        await SeedBlankAsync(DatabaseBlock("db-1"));
        var before = DateTimeOffset.UtcNow;
        await Task.Delay(5);
        await WriteBodyAsync("host");

        Assert.False(await _databases.RemoveBlankAsync("db-1", before));

        await WriteBodyAsync("host", DatabaseBlock("db-1"));
        Assert.True(await _databases.IsLiveAsync("db-1"));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task A_dropped_database_with_only_a_title_or_a_second_view_goes_to_the_trash(bool title)
    {
        await SeedBlankAsync(DatabaseBlock("db-1"));
        await _databases.UpdateAsync("db-1", record => title ? record with { Title = "Plans" } : record with { Views = [.. record.Views, .. record.Views] });
        await WriteBodyAsync("host");

        Assert.False(await _databases.RemoveBlankAsync("db-1", Later));
        Assert.NotNull(await _databases.MoveToHolderAsync("db-1"));
    }

    [Fact]
    public async Task A_dropped_database_with_content_is_not_removed()
    {
        await SeedAsync("host", "db-1");
        await WriteBodyAsync("host");

        Assert.False(await _databases.RemoveBlankAsync("db-1", Later));

        Assert.Equal(3, await RowCountAsync("db-1"));
    }

    [Fact]
    public async Task A_database_with_no_content_stays_when_a_row_page_has_a_page_or_a_database_of_its_own()
    {
        await SeedBlankAsync();
        await _profile.Notes.PutAsync(new Note { NoteId = "under", Title = "Under", ParentNoteId = "row" });
        Assert.False(await _databases.RemoveBlankAsync("db-1", Later));
        await _profile.Notes.DeleteAsync("under");

        var inside = NoteStoreKit.NewDatabase("row", "db-2") with { Placement = DatabaseNames.PlacementInline };
        Assert.True((await _databases.CreateAsync(inside, null, [])).IsSuccess);
        Assert.False(await _databases.RemoveBlankAsync("db-1", Later));
        Assert.NotNull(await _databases.GetAsync("db-2"));
    }

    [Fact]
    public async Task A_row_in_the_trash_stays_there_when_its_empty_database_is_removed()
    {
        await SeedBlankAsync();
        var entry = await DeleteNoteAsync("row");

        Assert.True(await _databases.RemoveBlankAsync("db-1", Later));

        Assert.Equal(TrashRestoreOutcome.Restored, await RestoreAsync(entry.Id));
        Assert.NotNull(await NoteAsync("row"));
    }
}
