using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>
/// A database follows its block. When the note that hosts it is destroyed or loses the block, another
/// stored note that holds the block becomes the host, and the rows stay.
/// </summary>
public sealed class DatabaseRehostTests
{
    private static Block DatabaseBlock(string databaseId) => new()
    {
        Type = BlockType.Database,
        Payload = new DatabasePayload(databaseId),
        Spans = [InlineSpan.Plain(string.Empty)],
    };

    private static Note NoteWith(string id, params string[] databaseIds)
    {
        var note = NewNote(id, id);
        note.Blocks = [.. databaseIds.Select(DatabaseBlock)];
        return note;
    }

    private static async Task SeedAsync(NoteStoreKit kit, string hostId, string databaseId, int rows = 3, string rowPrefix = "row")
    {
        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", databaseId), NoteWith(hostId, databaseId), NewRows(rows, rowPrefix));
        Assert.True(created.IsSuccess, created.ErrorMessage);
    }

    private static async Task CommitBodyAsync(NoteStoreKit kit, string noteId, params string[] databaseIds)
    {
        var ver = (await kit.StoredNotesAsync())[noteId].Ver;
        var result = await kit.Notes.CommitAsync(noteId, [.. databaseIds.Select(DatabaseBlock)], ver, Guid.NewGuid().ToString());
        Assert.Equal(NoteCommitOutcome.Applied, result.Outcome);
    }

    private static async Task PutHolderAsync(NoteStoreKit kit, string id, params string[] databaseIds)
    {
        var result = await kit.Notes.PutAsync(NoteWith(id, databaseIds));
        Assert.Equal(NoteCommitOutcome.Applied, result.Outcome);
    }

    private static Task<string?> HostOfAsync(NoteStoreKit kit, string databaseId) =>
        kit.TextAsync("SELECT HostNoteId FROM Databases WHERE Id = $id", ("$id", databaseId));

    private static Task<long> InHostBodyAsync(NoteStoreKit kit, string databaseId) =>
        kit.ScalarAsync("SELECT InHostBody FROM Databases WHERE Id = $id", ("$id", databaseId));

    private static Task<long> RowCountAsync(NoteStoreKit kit, string databaseId) =>
        kit.ScalarAsync("SELECT COUNT(*) FROM DatabaseRows WHERE DatabaseId = $id", ("$id", databaseId));

    private static async Task AssertRowNotesStoredAsync(NoteStoreKit kit, string databaseId)
    {
        var stored = await kit.StoredNotesAsync();
        var index = await kit.IndexAsync();
        foreach (var row in await kit.Databases.ListRowsAsync(databaseId))
        {
            Assert.True(stored.ContainsKey(row.NoteId), $"row note {row.NoteId} is missing");
            Assert.Contains(row.NoteId, index);
        }
    }

    // ---- Destroy time ------------------------------------------------------------------------------

    [Fact]
    public async Task A_cut_and_paste_whose_old_host_was_trashed_before_its_save_keeps_the_database_when_the_old_host_is_purged()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await PutHolderAsync(kit, "b", "db-1");
        await kit.Notes.CaptureNoteAsync("a", "e1");

        var refused = await kit.Notes.CommitAsync("a", [], (await kit.StoredNotesAsync())["a"].Ver, Guid.NewGuid().ToString());
        Assert.Equal(NoteCommitOutcome.NotFound, refused.Outcome);

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Equal("b", await HostOfAsync(kit, "db-1"));
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
        Assert.Equal(3, await RowCountAsync(kit, "db-1"));
        Assert.Equal(["b", "row-0", "row-1", "row-2"], (await kit.StoredNotesAsync()).Keys.Order());
        await AssertRowNotesStoredAsync(kit, "db-1");
        Assert.True(await kit.Databases.IsLiveAsync("db-1"));
    }

    [Fact]
    public async Task A_copy_keeps_the_database_with_the_other_note_when_the_original_host_is_purged()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await PutHolderAsync(kit, "b", "db-1");
        Assert.Equal("a", await HostOfAsync(kit, "db-1"));
        await kit.Notes.CaptureNoteAsync("a", "e1");

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Equal("b", await HostOfAsync(kit, "db-1"));
        Assert.Equal(3, await RowCountAsync(kit, "db-1"));
        await AssertRowNotesStoredAsync(kit, "db-1");
    }

    [Fact]
    public async Task A_hard_delete_of_the_host_also_hands_the_database_to_another_holder()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await PutHolderAsync(kit, "b", "db-1");

        Assert.True(await kit.Notes.DeleteAsync("a"));

        Assert.Equal("b", await HostOfAsync(kit, "db-1"));
        Assert.Equal(3, await RowCountAsync(kit, "db-1"));
    }

    [Fact]
    public async Task A_holder_saved_as_block_rows_takes_the_database_when_the_host_is_deleted()
    {
        await using var kit = new NoteStoreKit(blockRows: true);
        await SeedAsync(kit, "a", "db-1");
        await PutHolderAsync(kit, "b", "db-1");
        Assert.Equal(1L, await kit.ScalarAsync("SELECT COUNT(*) FROM NoteBlockOrder WHERE NoteId = 'b'"));

        Assert.True(await kit.Notes.DeleteAsync("a"));

        Assert.Equal("b", await HostOfAsync(kit, "db-1"));
        Assert.Equal(3, await RowCountAsync(kit, "db-1"));
    }

    [Fact]
    public async Task A_holder_in_the_trash_takes_the_database_when_no_live_note_holds_the_block()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await PutHolderAsync(kit, "b", "db-1");
        await kit.Notes.CaptureNoteAsync("b", "e-b");
        await kit.Notes.CaptureNoteAsync("a", "e-a");

        await kit.Notes.PurgeNoteAsync("e-a");

        Assert.Equal("b", await HostOfAsync(kit, "db-1"));
        Assert.Equal(3, await RowCountAsync(kit, "db-1"));
        Assert.Equal("e-b", (await kit.Notes.HeldNoteIdsAsync())["b"]);
        await AssertRowNotesStoredAsync(kit, "db-1");
    }

    [Fact]
    public async Task A_host_that_drops_the_block_keeps_the_database_when_the_only_other_holder_is_in_the_trash()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await PutHolderAsync(kit, "t", "db-1");
        await kit.Notes.CaptureNoteAsync("t", "e-t");

        await CommitBodyAsync(kit, "a");

        Assert.Equal("a", await HostOfAsync(kit, "db-1"));
        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));

        await kit.Notes.PurgeNoteAsync("e-t");

        Assert.Equal("a", await HostOfAsync(kit, "db-1"));
        Assert.Equal(1, await kit.ScalarAsync("SELECT COUNT(*) FROM Databases"));
        Assert.Equal(3, await RowCountAsync(kit, "db-1"));
        await AssertRowNotesStoredAsync(kit, "db-1");
    }

    [Fact]
    public async Task A_live_holder_wins_over_a_held_one_even_when_the_held_id_sorts_first()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await PutHolderAsync(kit, "b", "db-1");
        await PutHolderAsync(kit, "c", "db-1");
        await kit.Notes.CaptureNoteAsync("b", "e-b");
        await kit.Notes.CaptureNoteAsync("a", "e-a");

        await kit.Notes.PurgeNoteAsync("e-a");

        Assert.Equal("c", await HostOfAsync(kit, "db-1"));
    }

    [Fact]
    public async Task With_several_live_holders_the_lowest_note_id_takes_the_database()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await PutHolderAsync(kit, "d", "db-1");
        await PutHolderAsync(kit, "c", "db-1");
        await PutHolderAsync(kit, "e", "db-1");
        await kit.Notes.CaptureNoteAsync("a", "e-a");

        await kit.Notes.PurgeNoteAsync("e-a");

        Assert.Equal("c", await HostOfAsync(kit, "db-1"));
    }

    [Fact]
    public async Task With_no_holder_the_purge_destroys_the_database_and_its_rows()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await kit.Notes.PutAsync(NewNote("other"));
        await kit.Notes.CaptureNoteAsync("a", "e1");

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Equal(0, await kit.ScalarAsync("SELECT COUNT(*) FROM Databases"));
        Assert.Equal(0, await kit.ScalarAsync("SELECT COUNT(*) FROM DatabaseRows"));
        Assert.Equal(["other"], (await kit.StoredNotesAsync()).Keys.Order());
    }

    [Fact]
    public async Task A_row_note_that_holds_the_block_of_its_own_database_does_not_save_the_database()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await CommitBodyAsync(kit, "row-0", "db-1");
        await kit.Notes.CaptureNoteAsync("a", "e1");

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Equal(0, await kit.ScalarAsync("SELECT COUNT(*) FROM Databases"));
        Assert.Equal(0, await kit.ScalarAsync("SELECT COUNT(*) FROM DatabaseRows"));
        Assert.Empty(await kit.StoredNotesAsync());
    }

    [Fact]
    public async Task Two_databases_that_only_hold_each_others_blocks_are_destroyed_with_their_host()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "d1", 2, "r1");
        var second = await kit.Databases.CreateAsync(NewDatabase("a", "d2"), null, NewRows(2, "r2"));
        Assert.True(second.IsSuccess, second.ErrorMessage);
        await CommitBodyAsync(kit, "a", "d1", "d2");
        await CommitBodyAsync(kit, "r2-0", "d1");
        await CommitBodyAsync(kit, "r1-0", "d2");
        await kit.Notes.CaptureNoteAsync("a", "e1");

        await kit.Notes.PurgeNoteAsync("e1").WaitAsync(TimeSpan.FromSeconds(30));

        Assert.Equal(0, await kit.ScalarAsync("SELECT COUNT(*) FROM Databases"));
        Assert.Empty(await kit.StoredNotesAsync());
    }

    [Fact]
    public async Task The_only_holder_being_a_row_of_a_second_database_that_is_itself_kept_saves_both()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "d1", 2, "r1");
        var second = await kit.Databases.CreateAsync(NewDatabase("a", "d2"), null, NewRows(2, "r2"));
        Assert.True(second.IsSuccess, second.ErrorMessage);
        await CommitBodyAsync(kit, "a", "d1", "d2");
        await CommitBodyAsync(kit, "r2-0", "d1");
        await PutHolderAsync(kit, "z", "d2");
        await kit.Notes.CaptureNoteAsync("a", "e1");

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Equal("z", await HostOfAsync(kit, "d2"));
        Assert.Equal("r2-0", await HostOfAsync(kit, "d1"));
        Assert.Equal(2, await RowCountAsync(kit, "d1"));
        Assert.Equal(2, await RowCountAsync(kit, "d2"));
        await AssertRowNotesStoredAsync(kit, "d1");
        await AssertRowNotesStoredAsync(kit, "d2");
    }

    [Fact]
    public async Task Rows_the_purged_entry_holds_are_destroyed_even_when_the_database_moves_on()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await PutHolderAsync(kit, "b", "db-1");
        await kit.Notes.CaptureNoteAsync("row-0", "e1");
        await kit.Notes.CaptureNoteAsync("a", "e1");

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Equal("b", await HostOfAsync(kit, "db-1"));
        Assert.Equal(["row-1", "row-2"], (await kit.Databases.ListRowsAsync("db-1")).Select(r => r.NoteId).Order());
        Assert.Equal(["b", "row-1", "row-2"], (await kit.StoredNotesAsync()).Keys.Order());
        await AssertRowNotesStoredAsync(kit, "db-1");
    }

    [Fact]
    public async Task A_row_another_entry_holds_stays_a_held_row_when_the_database_moves_on()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await PutHolderAsync(kit, "b", "db-1");
        await kit.Notes.CaptureNoteAsync("row-0", "own");
        await kit.Notes.CaptureNoteAsync("a", "e1");

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Equal("b", await HostOfAsync(kit, "db-1"));
        Assert.Equal(3, await RowCountAsync(kit, "db-1"));
        Assert.Equal("own", (await kit.Notes.HeldNoteIdsAsync())["row-0"]);
        Assert.Contains("row-0", (await kit.StoredNotesAsync()).Keys);
    }

    [Fact]
    public async Task A_database_id_that_needs_json_escaping_is_still_found_in_a_holder()
    {
        await using var kit = new NoteStoreKit();
        const string id = "db<1>&+'q' é";
        await SeedAsync(kit, "a", id);
        await PutHolderAsync(kit, "b", id);
        await kit.Notes.CaptureNoteAsync("a", "e1");

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Equal("b", await HostOfAsync(kit, id));
        Assert.Equal(3, await RowCountAsync(kit, id));
    }

    [Fact]
    public async Task A_stored_row_that_is_not_in_the_note_index_is_not_a_holder()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await PutHolderAsync(kit, "stray", "db-1");
        var index = await kit.IndexAsync();
        index.Remove("stray");
        await kit.ExecAsync("UPDATE Storage SET Value = $value WHERE Key = 'notes_index'", ("$value", System.Text.Json.JsonSerializer.Serialize(index)));
        await kit.Notes.CaptureNoteAsync("a", "e1");

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Equal(0, await kit.ScalarAsync("SELECT COUNT(*) FROM Databases"));
    }

    [Fact]
    public async Task A_folder_row_that_mentions_the_id_is_not_a_holder()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await kit.ExecAsync("INSERT INTO Storage (Key, Value) VALUES ('note_folder_x', '{not json db-1')");
        await kit.ExecAsync("UPDATE Storage SET Value = json_insert(Value, '$[#]', 'folder_x') WHERE Key = 'notes_index'");
        await kit.Notes.CaptureNoteAsync("a", "e1");

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Equal(0, await kit.ScalarAsync("SELECT COUNT(*) FROM Databases"));
    }

    [Fact]
    public async Task A_holder_that_mentions_the_id_but_will_not_parse_keeps_the_database_instead_of_destroying_it()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await kit.ExecAsync("INSERT INTO Storage (Key, Value) VALUES ('note_broken', '{not json db-1')");
        await kit.ExecAsync("UPDATE Storage SET Value = json_insert(Value, '$[#]', 'broken') WHERE Key = 'notes_index'");
        await kit.Notes.CaptureNoteAsync("a", "e1");

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Equal(1, await kit.ScalarAsync("SELECT COUNT(*) FROM Databases"));
        Assert.Equal(3, await RowCountAsync(kit, "db-1"));
        Assert.Equal(1, await kit.ScalarAsync("SELECT COUNT(*) FROM Storage WHERE Key = 'note_broken'"));
        Assert.Equal(3, await kit.ScalarAsync("SELECT COUNT(*) FROM Storage WHERE Key LIKE 'note_row-%'"));
    }

    [Fact]
    public async Task Rows_keep_the_old_host_as_their_parent_note_after_the_database_moves()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await PutHolderAsync(kit, "b", "db-1");
        await kit.Notes.CaptureNoteAsync("a", "e1");

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Equal("b", await HostOfAsync(kit, "db-1"));
        var stored = await kit.StoredNotesAsync();
        Assert.All(["row-0", "row-1", "row-2"], id => Assert.Equal("a", stored[id].ParentNoteId));
    }

    // ---- Save time ---------------------------------------------------------------------------------

    [Fact]
    public async Task A_host_that_loses_its_block_hands_the_database_to_the_note_that_already_holds_it()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await PutHolderAsync(kit, "b", "db-1");

        await CommitBodyAsync(kit, "a");

        Assert.Equal("b", await HostOfAsync(kit, "db-1"));
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
        Assert.Equal(3, await RowCountAsync(kit, "db-1"));
    }

    [Fact]
    public async Task A_host_that_loses_its_block_with_no_other_holder_keeps_the_database_and_clears_the_flag()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");

        await CommitBodyAsync(kit, "a");

        Assert.Equal("a", await HostOfAsync(kit, "db-1"));
        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));
    }

    [Fact]
    public async Task Saving_a_block_into_a_note_when_the_host_no_longer_holds_it_moves_the_database_there()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await CommitBodyAsync(kit, "a");
        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));

        await PutHolderAsync(kit, "b", "db-1");

        Assert.Equal("b", await HostOfAsync(kit, "db-1"));
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
    }

    [Fact]
    public async Task Saving_a_block_into_a_note_when_the_host_row_is_gone_moves_the_database_there()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await kit.ExecAsync("DELETE FROM Storage WHERE Key = 'note_a'");

        await PutHolderAsync(kit, "b", "db-1");

        Assert.Equal("b", await HostOfAsync(kit, "db-1"));
    }

    [Fact]
    public async Task Saving_a_copy_of_a_block_while_the_host_still_holds_it_leaves_the_database_where_it_is()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");

        await PutHolderAsync(kit, "b", "db-1");

        Assert.Equal("a", await HostOfAsync(kit, "db-1"));
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
    }

    [Fact]
    public async Task A_row_of_the_database_is_never_chosen_as_its_host_and_a_plain_note_still_is()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "a", "db-1");
        await CommitBodyAsync(kit, "a");

        await CommitBodyAsync(kit, "row-0", "db-1");

        Assert.Equal("a", await HostOfAsync(kit, "db-1"));
        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));

        await PutHolderAsync(kit, "z", "db-1");

        Assert.Equal("z", await HostOfAsync(kit, "db-1"));
    }

    [Fact]
    public async Task A_note_that_sits_below_the_database_through_another_database_is_never_chosen_as_its_host()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "h1", "d1", 2, "r1");
        var second = await kit.Databases.CreateAsync(NewDatabase("r1-0", "d2"), null, NewRows(2, "r2"));
        Assert.True(second.IsSuccess, second.ErrorMessage);
        await CommitBodyAsync(kit, "r1-0", "d2");
        await CommitBodyAsync(kit, "h1");
        Assert.Equal(0, await InHostBodyAsync(kit, "d1"));

        await CommitBodyAsync(kit, "r2-0", "d1");

        Assert.Equal("h1", await HostOfAsync(kit, "d1"));
        Assert.Equal("r1-0", await HostOfAsync(kit, "d2"));

        await PutHolderAsync(kit, "z", "d1");

        Assert.Equal("z", await HostOfAsync(kit, "d1"));
    }
}
