using System.Globalization;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>
/// <c>InHostBody</c>, the derived liveness read and the row projection, driven through the real
/// note store on a temp file.
/// </summary>
public sealed class DatabaseLifecycleTests
{
    private const string TimePattern = @"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}\+00:00$";
    private const string RepairKeySql = "SELECT Value FROM Storage WHERE Key = 'databases_repair_needed'";

    private static Block DatabaseBlock(string databaseId, List<Block>? children = null) => new()
    {
        Type = BlockType.Database,
        Payload = new DatabasePayload(databaseId),
        Spans = [InlineSpan.Plain(string.Empty)],
        Children = children,
    };

    private static Block TextBlock(string text = "text", List<Block>? children = null) => new()
    {
        Type = BlockType.Text,
        Spans = [InlineSpan.Plain(text)],
        Children = children,
    };

    private static Note HostWith(string id, params Block[] blocks)
    {
        var note = NewNote(id, "Host");
        note.Blocks = [.. blocks];
        return note;
    }

    private static async Task CommitBodyAsync(NoteStoreKit kit, string noteId, params Block[] blocks)
    {
        var ver = (await kit.StoredNotesAsync())[noteId].Ver;
        var result = await kit.Notes.CommitAsync(noteId, blocks, ver, Guid.NewGuid().ToString());
        Assert.Equal(NoteCommitOutcome.Applied, result.Outcome);
    }

    private static async Task<long> InHostBodyAsync(NoteStoreKit kit, string databaseId) =>
        await kit.ScalarAsync("SELECT InHostBody FROM Databases WHERE Id = $id", ("$id", databaseId));

    private static async Task CreateInlineAsync(NoteStoreKit kit, string hostId, string databaseId)
    {
        var created = await kit.Databases.CreateAsync(NewDatabase(hostId, databaseId), null, []);
        Assert.True(created.IsSuccess, created.ErrorMessage);
    }

    private static async Task SeedRowAsync(NoteStoreKit kit)
    {
        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostWith("host", DatabaseBlock("db-1")), NewRows(1));
        Assert.True(created.IsSuccess, created.ErrorMessage);
    }

    // ---- InHostBody --------------------------------------------------------------------------------

    [Fact]
    public async Task A_new_full_page_database_is_live_once_its_host_body_holds_the_block()
    {
        await using var kit = new NoteStoreKit();

        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostWith("host", DatabaseBlock("db-1")), NewRows(2));

        Assert.True(created.IsSuccess, created.ErrorMessage);
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
        Assert.True(await kit.Databases.IsLiveAsync("db-1"));
        Assert.Equal(["db-1"], await kit.Databases.ListLiveAsync(["db-1", "other"]));
    }

    [Fact]
    public async Task A_new_database_whose_host_body_lacks_the_block_is_not_live_until_a_commit_adds_it()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(HostWith("host", TextBlock()));
        await CreateInlineAsync(kit, "host", "db-1");

        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));
        Assert.False(await kit.Databases.IsLiveAsync("db-1"));

        await CommitBodyAsync(kit, "host", TextBlock(), DatabaseBlock("db-1"));

        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
        Assert.True(await kit.Databases.IsLiveAsync("db-1"));
    }

    [Fact]
    public async Task A_commit_that_removes_the_block_clears_the_flag_and_putting_it_back_sets_it_again()
    {
        await using var kit = new NoteStoreKit();
        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostWith("host", DatabaseBlock("db-1")), []);
        Assert.True(created.IsSuccess);

        await CommitBodyAsync(kit, "host", TextBlock());
        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));
        Assert.False(await kit.Databases.IsLiveAsync("db-1"));

        await CommitBodyAsync(kit, "host", TextBlock(), DatabaseBlock("db-1"));
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
        Assert.True(await kit.Databases.IsLiveAsync("db-1"));
    }

    [Fact]
    public async Task A_host_saved_as_block_rows_keeps_its_database_through_every_kind_of_write()
    {
        await using var kit = new NoteStoreKit(blockRows: true);
        await kit.Notes.PutAsync(HostWith("host", TextBlock("a"), TextBlock("b")));
        await CreateInlineAsync(kit, "host", "db-1");
        await ChangeAsync(1, 1, b => [b[1], DatabaseBlock("db-1")]);
        Assert.Equal(1L, await kit.ScalarAsync("SELECT COUNT(*) FROM NoteBlockOrder WHERE NoteId = 'host'"));
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));

        var stored = (await kit.Notes.LoadAsync("host")).Value!;
        await kit.Notes.UpdateMetadataAsync("host", NoteMetadata.FromNote(stored) with { Title = "Renamed" });
        await kit.Notes.EditTagsAsync("host", ["tag"], []);
        Assert.Equal(NoteCommitOutcome.Applied, (await kit.Notes.RenameAsync("host", "Named")).Outcome);
        Assert.Equal(3, (await kit.Notes.LoadAsync("host")).Value!.Blocks!.Count);
        await ChangeAsync(0, 1, b => [TextBlock("a edited")]);
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
        Assert.Equal("host", await kit.TextAsync("SELECT HostNoteId FROM Databases WHERE Id = 'db-1'"));

        await ChangeAsync(2, 1, _ => []);
        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));

        await ChangeAsync(2, 0, _ => [DatabaseBlock("db-1")]);
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));

        async Task ChangeAsync(int from, int removed, Func<List<Block>, List<Block>> put)
        {
            var note = (await kit.Notes.LoadAsync("host")).Value!;
            var blocks = note.Blocks!;
            var inserted = put(blocks);
            List<Block> after = [.. blocks.Take(from), .. inserted, .. blocks.Skip(from + removed)];
            Mnemo.Core.Identity.BlockSids.Repair(after, new Mnemo.Core.Identity.SidGenerator());
            var change = new NoteContentChange(from, removed, after.Count, Mnemo.Core.Identity.BlockSids.HashOf(after), inserted);
            var result = await kit.Notes.CommitChangeAsync("host", change, note.Ver, Guid.NewGuid().ToString());
            Assert.Equal(NoteCommitOutcome.Applied, result.Outcome);
        }
    }

    [Fact]
    public async Task A_note_saved_as_block_rows_takes_over_a_database_whose_block_a_block_save_adds()
    {
        await using var kit = new NoteStoreKit(blockRows: true);
        await kit.Notes.PutAsync(HostWith("old", TextBlock("a"), DatabaseBlock("db-1")));
        await CreateInlineAsync(kit, "old", "db-1");
        await ChangeBlocksAsync(kit, "old", 1, 1, []);
        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));

        await kit.Notes.PutAsync(HostWith("new", TextBlock("b"), TextBlock("c")));
        Assert.Equal(1L, await kit.ScalarAsync("SELECT COUNT(*) FROM NoteBlockOrder WHERE NoteId = 'new'"));
        await ChangeBlocksAsync(kit, "new", 1, 0, [DatabaseBlock("db-1")]);

        Assert.Equal("new", await kit.TextAsync("SELECT HostNoteId FROM Databases WHERE Id = 'db-1'"));
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
    }

    [Fact]
    public async Task A_damaged_host_saved_as_block_rows_can_still_be_renamed_and_asks_for_a_repair_when_its_database_is_removed()
    {
        await using var kit = new NoteStoreKit(blockRows: true);
        await kit.Notes.PutAsync(HostWith("host", TextBlock("a"), DatabaseBlock("db-1")));
        await CreateInlineAsync(kit, "host", "db-1");
        await kit.ExecAsync("DELETE FROM NoteBlocks WHERE NoteId = 'host' AND Sid = (SELECT json_extract(Sids, '$[0]') FROM NoteBlockOrder WHERE NoteId = 'host')");

        var stored = (await kit.StoredNotesAsync())["host"];
        var result = await kit.Notes.UpdateMetadataAsync("host", NoteMetadata.FromNote(stored) with { Title = "Renamed" });

        Assert.Equal(NoteCommitOutcome.Applied, result.Outcome);
        Assert.Equal("Renamed", (await kit.StoredNotesAsync())["host"].Title);
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));

        // Taking the database out needs the rest of the body, and that cannot be read.
        var sids = System.Text.Json.JsonSerializer.Deserialize<List<string>>((await kit.TextAsync("SELECT Sids FROM NoteBlockOrder WHERE NoteId = 'host'"))!)!;
        var removal = new NoteContentChange(1, 1, 1, Mnemo.Core.Identity.BlockSids.HashOf([sids[0]]), []);
        Assert.Equal(NoteCommitOutcome.Applied, (await kit.Notes.CommitChangeAsync("host", removal, stored.Ver, "remove")).Outcome);
        Assert.Equal("true", await kit.TextAsync(RepairKeySql));
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
    }

    /// <summary>Counts how often the store hands the whole body over, on top of the real bookkeeping.</summary>
    private sealed class CountingParticipant : INoteWriteParticipant
    {
        private readonly DatabaseNoteParticipant _inner = new();

        public int Bodies { get; private set; }

        public int Heads { get; private set; }

        public Exception? FailNext { get; set; }

        public Task OnNoteWrittenAsync(SqliteConnection connection, SqliteTransaction transaction, Note note, CancellationToken cancellationToken)
        {
            Bodies++;
            if (FailNext is { } failure)
            {
                FailNext = null;
                throw failure;
            }

            return _inner.OnNoteWrittenAsync(connection, transaction, note, cancellationToken);
        }

        public Task OnNoteWrittenBesideDatabasesAsync(SqliteConnection connection, SqliteTransaction transaction, Note note, CancellationToken cancellationToken)
        {
            Heads++;
            return _inner.OnNoteWrittenBesideDatabasesAsync(connection, transaction, note, cancellationToken);
        }

        public Task<bool> NeedsBodyAsync(SqliteConnection connection, SqliteTransaction transaction, string noteId, CancellationToken cancellationToken) =>
            _inner.NeedsBodyAsync(connection, transaction, noteId, cancellationToken);

        public Task<DestroyExpansion> ExpandDestroySetAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> ids, string? purgingEntryId, CancellationToken cancellationToken) =>
            _inner.ExpandDestroySetAsync(connection, transaction, ids, purgingEntryId, cancellationToken);

        public Task OnNotesDestroyedAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> destroyed, IReadOnlyCollection<string> detached, IReadOnlyCollection<string> databases, CancellationToken cancellationToken) =>
            _inner.OnNotesDestroyedAsync(connection, transaction, destroyed, detached, databases, cancellationToken);

        public Task<IReadOnlySet<string>> FindOwnedNotesAsync(SqliteConnection connection, SqliteTransaction? transaction, IReadOnlyCollection<string> noteIds, CancellationToken cancellationToken) =>
            _inner.FindOwnedNotesAsync(connection, transaction, noteIds, cancellationToken);
    }

    private static async Task<(NoteStoreKit Kit, CountingParticipant Counter)> HostWithCounterAsync()
    {
        var kit = new NoteStoreKit(blockRows: true);
        await kit.Notes.PutAsync(HostWith("host", TextBlock("a"), DatabaseBlock("db-1"), TextBlock("b")));
        await CreateInlineAsync(kit, "host", "db-1");
        var counter = new CountingParticipant();
        kit.Notes.AttachParticipant(counter);
        return (kit, counter);
    }

    [Fact]
    public async Task Typing_in_and_renaming_a_host_does_not_read_its_body()
    {
        var (kit, counter) = await HostWithCounterAsync();
        await using var _ = kit;

        await ChangeBlocksAsync(kit, "host", 0, 1, [TextBlock("typed")]);
        await ChangeBlocksAsync(kit, "host", 3, 0, [TextBlock("added")]);
        await kit.Notes.RenameAsync("host", "Renamed");
        await kit.Notes.EditTagsAsync("host", ["t"], []);

        Assert.Equal((0, 4), (counter.Bodies, counter.Heads));
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
        Assert.True(await kit.Databases.IsLiveAsync("db-1"));
    }

    [Fact]
    public async Task A_block_save_that_removes_replaces_or_returns_the_database_is_followed()
    {
        var (kit, _) = await HostWithCounterAsync();
        await using var __ = kit;

        await ChangeBlocksAsync(kit, "host", 1, 1, []);
        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));

        await ChangeBlocksAsync(kit, "host", 1, 0, [DatabaseBlock("db-1")]);
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));

        var sid = (await kit.Notes.LoadAsync("host")).Value!.Blocks![1].Sid;
        var text = TextBlock("turned into text");
        text.Sid = sid;
        await ChangeBlocksAsync(kit, "host", 1, 1, [text]);
        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));
    }

    [Fact]
    public async Task A_database_inside_another_block_is_seen_when_that_block_goes()
    {
        await using var kit = new NoteStoreKit(blockRows: true);
        var column = TextBlock("parent");
        column.Children = [DatabaseBlock("db-1")];
        await kit.Notes.PutAsync(HostWith("host", TextBlock("a"), column));
        await CreateInlineAsync(kit, "host", "db-1");
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));

        await ChangeBlocksAsync(kit, "host", 1, 1, []);

        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));
    }

    [Fact]
    public async Task A_removal_that_failed_is_picked_up_by_the_next_save_and_hands_the_database_over()
    {
        var (kit, counter) = await HostWithCounterAsync();
        await using var _ = kit;
        await kit.Notes.PutAsync(HostWith("other", DatabaseBlock("db-1")));

        counter.FailNext = new InvalidOperationException("boom");
        await ChangeBlocksAsync(kit, "host", 1, 1, []);
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
        Assert.Equal("true", await kit.TextAsync(RepairKeySql));

        await ChangeBlocksAsync(kit, "host", 0, 1, [TextBlock("typed")]);

        Assert.Equal("other", await kit.TextAsync("SELECT HostNoteId FROM Databases WHERE Id = 'db-1'"));
    }

    [Fact]
    public async Task Emptying_a_host_with_a_whole_save_without_blocks_is_followed()
    {
        var (kit, _) = await HostWithCounterAsync();
        await using var __ = kit;
        var ver = (await kit.StoredNotesAsync())["host"].Ver;

        Assert.Equal(NoteCommitOutcome.Applied, (await kit.Notes.CommitAsync("host", null, ver, "empty")).Outcome);

        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));
    }

    private static async Task ChangeBlocksAsync(NoteStoreKit kit, string noteId, int from, int removed, List<Block> inserted)
    {
        var note = (await kit.Notes.LoadAsync(noteId)).Value!;
        var blocks = note.Blocks!;
        List<Block> after = [.. blocks.Take(from), .. inserted, .. blocks.Skip(from + removed)];
        Mnemo.Core.Identity.BlockSids.Repair(after, new Mnemo.Core.Identity.SidGenerator());
        var change = new NoteContentChange(from, removed, after.Count, Mnemo.Core.Identity.BlockSids.HashOf(after), inserted);
        Assert.Equal(NoteCommitOutcome.Applied, (await kit.Notes.CommitChangeAsync(noteId, change, note.Ver, Guid.NewGuid().ToString())).Outcome);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task A_host_restored_from_the_trash_to_the_root_keeps_its_database(bool blockRows)
    {
        await using var kit = new NoteStoreKit(blockRows: blockRows);
        // Its folder is gone, so the restore writes the note again at the root.
        var host = HostWith("host", TextBlock("a"), DatabaseBlock("db-1"));
        host.FolderId = "gone";
        await kit.Notes.PutAsync(host);
        await CreateInlineAsync(kit, "host", "db-1");
        Assert.Equal(blockRows ? 1L : 0L, await kit.ScalarAsync("SELECT COUNT(*) FROM NoteBlockOrder WHERE NoteId = 'host'"));
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));

        await kit.Notes.CaptureNoteAsync("host", "e1");
        Assert.Equal(TrashRestoreOutcome.Rooted, (await kit.Notes.RestoreNoteAsync("e1")).Outcome);

        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
        Assert.Equal("host", await kit.TextAsync("SELECT HostNoteId FROM Databases WHERE Id = 'db-1'"));
        Assert.True(await kit.Databases.IsLiveAsync("db-1"));
        Assert.Equal(2, (await kit.Notes.LoadAsync("host")).Value!.Blocks!.Count);
    }

    [Fact]
    public async Task A_block_nested_at_any_depth_counts()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(HostWith("host", TextBlock()));
        await CreateInlineAsync(kit, "host", "db-1");
        await CreateInlineAsync(kit, "host", "db-2");

        await CommitBodyAsync(kit, "host", TextBlock("outer", [TextBlock("middle", [DatabaseBlock("db-1")]), DatabaseBlock("db-2")]));

        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
        Assert.Equal(1, await InHostBodyAsync(kit, "db-2"));
    }

    [Fact]
    public async Task A_put_and_a_conditional_put_update_the_flag_too()
    {
        await using var kit = new NoteStoreKit();
        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostWith("host", DatabaseBlock("db-1")), []);
        Assert.True(created.IsSuccess);

        Assert.Equal(NoteCommitOutcome.Applied, (await kit.Notes.PutAsync(HostWith("host", TextBlock()))).Outcome);
        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));

        var stored = (await kit.StoredNotesAsync())["host"];
        Assert.Equal(NoteCommitOutcome.Applied, (await kit.Notes.PutIfUnchangedAsync(HostWith("host", DatabaseBlock("db-1")), stored.Ver)).Outcome);
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
    }

    [Fact]
    public async Task Changing_the_host_recomputes_the_flag_from_the_new_hosts_body()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(HostWith("with-block", DatabaseBlock("db-1")));
        await kit.Notes.PutAsync(HostWith("without-block", TextBlock()));
        await CreateInlineAsync(kit, "without-block", "db-1");
        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));

        await kit.Databases.UpdateAsync("db-1", record => record with { HostNoteId = "with-block" });
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));

        await kit.Databases.UpdateAsync("db-1", record => record with { HostNoteId = "without-block" });
        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));

        await kit.Databases.UpdateAsync("db-1", record => record with { HostNoteId = "with-block" });
        await kit.Databases.UpdateAsync("db-1", record => record with { HostNoteId = "not-stored" });
        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));
    }

    [Fact]
    public async Task A_block_naming_a_database_another_note_hosts_changes_nothing_while_the_host_holds_it()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(HostWith("host", TextBlock()));
        await kit.Notes.PutAsync(HostWith("other", TextBlock()));
        await CreateInlineAsync(kit, "host", "db-1");

        await CommitBodyAsync(kit, "host", DatabaseBlock("db-1"));
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));

        await CommitBodyAsync(kit, "other", DatabaseBlock("db-1"));
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
        Assert.Equal("host", await kit.TextAsync("SELECT HostNoteId FROM Databases WHERE Id = 'db-1'"));

        await CommitBodyAsync(kit, "other", TextBlock());
        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
    }

    [Fact]
    public async Task A_block_with_no_id_matches_no_database()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(HostWith("host", TextBlock()));
        await CreateInlineAsync(kit, "host", "db-1");

        await CommitBodyAsync(kit, "host", DatabaseBlock(string.Empty));

        Assert.Equal(0, await InHostBodyAsync(kit, "db-1"));
    }

    // ---- Liveness ----------------------------------------------------------------------------------

    [Fact]
    public async Task A_database_whose_host_is_trashed_is_not_live_and_comes_back_when_the_host_is_restored()
    {
        await using var kit = new NoteStoreKit();
        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostWith("host", DatabaseBlock("db-1")), NewRows(1));
        Assert.True(created.IsSuccess);

        Assert.NotNull(await kit.Notes.CaptureNoteAsync("host", "entry-1"));

        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
        Assert.False(await kit.Databases.IsLiveAsync("db-1"));
        Assert.Empty(await kit.Databases.ListLiveAsync(["db-1"]));

        await kit.Notes.RestoreNoteAsync("entry-1");

        Assert.True(await kit.Databases.IsLiveAsync("db-1"));
        Assert.Equal(["db-1"], await kit.Databases.ListLiveAsync(["db-1"]));
    }

    [Fact]
    public async Task A_liveness_read_does_not_wait_for_another_connection_that_holds_the_write_lock()
    {
        await using var kit = new NoteStoreKit();
        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostWith("host", DatabaseBlock("db-1")), []);
        Assert.True(created.IsSuccess);

        await using var writer = new SqliteConnection($"Data Source={kit.DatabasePath};Pooling=False");
        await writer.OpenAsync();
        await using var tx = (SqliteTransaction)await writer.BeginTransactionAsync();
        await using (var write = writer.CreateCommand())
        {
            write.Transaction = tx;
            write.CommandText = "INSERT OR REPLACE INTO Storage (Key, Value) VALUES ('lock_probe', 'x')";
            await write.ExecuteNonQueryAsync();
        }

        try
        {
            Assert.True(await kit.Databases.IsLiveAsync("db-1").WaitAsync(TimeSpan.FromSeconds(2)));
            Assert.Equal(["db-1"], await kit.Databases.ListLiveAsync(["db-1"]).WaitAsync(TimeSpan.FromSeconds(2)));
        }
        finally
        {
            await tx.RollbackAsync();
        }
    }

    [Fact]
    public async Task A_database_whose_host_note_is_not_stored_is_not_live()
    {
        await using var kit = new NoteStoreKit();
        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostWith("host", DatabaseBlock("db-1")), []);
        Assert.True(created.IsSuccess);

        await kit.ExecAsync("DELETE FROM Storage WHERE Key = 'note_host'");

        Assert.Equal(1, await InHostBodyAsync(kit, "db-1"));
        Assert.False(await kit.Databases.IsLiveAsync("db-1"));
    }

    [Fact]
    public async Task Liveness_of_an_unknown_database_or_an_empty_list_is_false_and_empty()
    {
        await using var kit = new NoteStoreKit();

        Assert.False(await kit.Databases.IsLiveAsync("nope"));
        Assert.Empty(await kit.Databases.ListLiveAsync([]));
    }

    [Fact]
    public async Task The_database_of_a_row_is_found_by_its_note_id()
    {
        await using var kit = new NoteStoreKit();
        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostWith("host", DatabaseBlock("db-1")), NewRows(2));
        Assert.True(created.IsSuccess);

        Assert.Equal("db-1", await kit.Databases.GetRowDatabaseIdAsync("row-1"));
        Assert.Null(await kit.Databases.GetRowDatabaseIdAsync("host"));
        Assert.Null(await kit.Databases.GetRowDatabaseIdAsync("nobody"));
    }

    // ---- Projection --------------------------------------------------------------------------------

    private static async Task<(string Title, string? Emoji, string? Created, string? Modified)> ProjectionAsync(NoteStoreKit kit, string noteId)
    {
        await using var connection = new SqliteConnection($"Data Source={kit.DatabasePath}");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT Title, Emoji, CreatedAt, ModifiedAt FROM DatabaseRows WHERE NoteId = $id";
        cmd.Parameters.AddWithValue("$id", noteId);
        await using var reader = await cmd.ExecuteReaderAsync();
        Assert.True(await reader.ReadAsync());
        return (
            reader.GetString(0),
            reader.IsDBNull(1) ? null : reader.GetString(1),
            reader.IsDBNull(2) ? null : reader.GetString(2),
            reader.IsDBNull(3) ? null : reader.GetString(3));
    }

    private static string Pinned(DateTime value) =>
        new DateTimeOffset(DateTime.SpecifyKind(value, DateTimeKind.Utc), TimeSpan.Zero).ToString("O", CultureInfo.InvariantCulture);

    [Fact]
    public async Task A_rename_through_metadata_updates_the_projection()
    {
        await using var kit = new NoteStoreKit();
        await SeedRowAsync(kit);
        var note = (await kit.StoredNotesAsync())["row-0"];

        await kit.Notes.UpdateMetadataAsync("row-0", NoteMetadata.FromNote(note) with { Title = "Renamed", Emoji = "x" });

        var after = (await kit.StoredNotesAsync())["row-0"];
        var projection = await ProjectionAsync(kit, "row-0");
        Assert.Equal("Renamed", projection.Title);
        Assert.Equal("x", projection.Emoji);
        Assert.Equal(Pinned(after.CreatedAt), projection.Created);
        Assert.Equal(Pinned(after.ModifiedAt), projection.Modified);
        Assert.Matches(TimePattern, projection.Modified!);
    }

    [Fact]
    public async Task A_tag_edit_and_a_tag_rename_move_the_modified_time_in_the_projection()
    {
        await using var kit = new NoteStoreKit();
        await SeedRowAsync(kit);
        var first = (await ProjectionAsync(kit, "row-0")).Modified;

        await Task.Delay(5);
        await kit.Notes.EditTagsAsync("row-0", ["a"], []);
        var afterEdit = await ProjectionAsync(kit, "row-0");
        Assert.NotEqual(first, afterEdit.Modified);
        Assert.Equal(Pinned((await kit.StoredNotesAsync())["row-0"].ModifiedAt), afterEdit.Modified);

        await Task.Delay(5);
        await kit.Notes.RenameTagAsync("row-0", "a", "b");
        var afterRename = await ProjectionAsync(kit, "row-0");
        Assert.NotEqual(afterEdit.Modified, afterRename.Modified);
        Assert.Equal(Pinned((await kit.StoredNotesAsync())["row-0"].ModifiedAt), afterRename.Modified);
    }

    [Fact]
    public async Task A_sync_style_put_updates_the_projection()
    {
        await using var kit = new NoteStoreKit();
        await SeedRowAsync(kit);
        var note = (await kit.StoredNotesAsync())["row-0"];
        note.Title = "From another device";
        note.Emoji = "y";

        var result = await kit.Notes.PutIfUnchangedAsync(note, note.Ver);

        Assert.Equal(NoteCommitOutcome.Applied, result.Outcome);
        var projection = await ProjectionAsync(kit, "row-0");
        Assert.Equal("From another device", projection.Title);
        Assert.Equal("y", projection.Emoji);
        Assert.Equal(Pinned((await kit.StoredNotesAsync())["row-0"].ModifiedAt), projection.Modified);
    }

    [Fact]
    public async Task An_unchanged_projection_is_not_rewritten()
    {
        await using var kit = new NoteStoreKit();
        await SeedRowAsync(kit);
        await kit.ExecAsync("CREATE TABLE RowWrites (N INTEGER NOT NULL)");
        await kit.ExecAsync("CREATE TRIGGER CountRowWrites AFTER UPDATE ON DatabaseRows BEGIN INSERT INTO RowWrites VALUES (1); END");
        var before = await ProjectionAsync(kit, "row-0");

        // A migrated write keeps the times and the title, so nothing in the projection differs.
        await kit.Notes.WriteMigratedAsync((await kit.StoredNotesAsync())["row-0"]);
        // A tag edit that changes nothing writes no note and tells nobody.
        await kit.Notes.EditTagsAsync("row-0", [], ["absent"]);

        Assert.Equal(0, await kit.ScalarAsync("SELECT COUNT(*) FROM RowWrites"));
        Assert.Equal(before, await ProjectionAsync(kit, "row-0"));

        await kit.Notes.UpdateMetadataAsync("row-0", NoteMetadata.FromNote((await kit.StoredNotesAsync())["row-0"]) with { Title = "Changed" });

        Assert.Equal(1, await kit.ScalarAsync("SELECT COUNT(*) FROM RowWrites"));
    }

    [Fact]
    public async Task A_note_that_is_not_a_row_gets_no_projection()
    {
        await using var kit = new NoteStoreKit();
        await SeedRowAsync(kit);

        await kit.Notes.PutAsync(NewNote("plain", "Plain"));

        Assert.Equal(0, await kit.ScalarAsync("SELECT COUNT(*) FROM DatabaseRows WHERE NoteId = 'plain'"));
    }

    [Fact]
    public async Task A_restore_that_roots_a_note_updates_its_projection()
    {
        await using var kit = new NoteStoreKit();
        await SeedRowAsync(kit);
        var row = (await kit.StoredNotesAsync())["row-0"];
        row.FolderId = "gone-folder";
        await kit.Notes.PutAsync(row);
        await kit.Notes.CaptureNoteAsync("row-0", "entry-1");
        await kit.ExecAsync("UPDATE DatabaseRows SET Title = 'stale' WHERE NoteId = 'row-0'");

        var restore = await kit.Notes.RestoreNoteAsync("entry-1");

        Assert.Equal(TrashRestoreOutcome.Rooted, restore.Outcome);
        Assert.Equal("Row 0", (await ProjectionAsync(kit, "row-0")).Title);
    }

    // ---- Which writes tell the participant --------------------------------------------------------

    private sealed class RecordingParticipant : INoteWriteParticipant
    {
        public List<string> Told { get; } = [];

        public Task OnNoteWrittenAsync(SqliteConnection connection, SqliteTransaction transaction, Note note, CancellationToken cancellationToken)
        {
            Told.Add(note.NoteId);
            return Task.CompletedTask;
        }

        public Task<DestroyExpansion> ExpandDestroySetAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> ids, string? purgingEntryId, CancellationToken cancellationToken) =>
            Task.FromResult(new DestroyExpansion([.. ids], [], []));

        public Task OnNotesDestroyedAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> destroyed, IReadOnlyCollection<string> detached, IReadOnlyCollection<string> databases, CancellationToken cancellationToken) =>
            Task.CompletedTask;

        public Task<IReadOnlySet<string>> FindOwnedNotesAsync(SqliteConnection connection, SqliteTransaction? transaction, IReadOnlyCollection<string> noteIds, CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlySet<string>>(new HashSet<string>());
    }

    [Fact]
    public async Task Every_write_path_tells_the_participant_once_per_note_written()
    {
        await using var kit = new NoteStoreKit();
        await kit.Databases.InitializeAsync();
        var recorder = new RecordingParticipant();
        kit.Notes.AttachParticipant(recorder);

        await kit.Notes.PutAsync(NewNote("a", "A"));
        Assert.Equal(["a"], recorder.Told);
        recorder.Told.Clear();

        var ver = (await kit.StoredNotesAsync())["a"].Ver;
        await kit.Notes.CommitAsync("a", [TextBlock()], ver, "r1");
        await kit.Notes.UpdateMetadataAsync("a", NoteMetadata.FromNote((await kit.StoredNotesAsync())["a"]) with { Title = "A2" });
        await kit.Notes.EditTagsAsync("a", ["t"], []);
        await kit.Notes.RenameTagAsync("a", "t", "u");
        await kit.Notes.WriteMigratedAsync((await kit.StoredNotesAsync())["a"]);
        Assert.Equal(["a", "a", "a", "a", "a"], recorder.Told);
        recorder.Told.Clear();

        // These write nothing, so they tell nobody.
        await kit.Notes.EditTagsAsync("a", [], ["missing"]);
        await kit.Notes.RenameTagAsync("a", "missing", "other");
        await kit.Notes.CommitAsync("a", [TextBlock()], 0, "r2");
        await kit.Notes.CommitAsync("nobody", [TextBlock()], 0, "r3");
        Assert.Empty(recorder.Told);

        var shared = await kit.Notes.WriteSharedAsync(write => write.CreateNotesAsync([NewNote("b"), NewNote("c")]));
        Assert.True(shared.IsSuccess);
        Assert.Equal(["b", "c"], recorder.Told);
        recorder.Told.Clear();

        var rooted = (await kit.StoredNotesAsync())["b"];
        rooted.FolderId = "gone-folder";
        await kit.Notes.PutAsync(rooted);
        recorder.Told.Clear();
        await kit.Notes.CaptureNoteAsync("b", "entry-1");
        await kit.Notes.RestoreNoteAsync("entry-1");
        Assert.Equal(["b"], recorder.Told);
        recorder.Told.Clear();

        await kit.Notes.CaptureNoteAsync("c", "entry-2");
        await kit.Notes.RestoreNoteAsync("entry-2");
        Assert.Empty(recorder.Told);
    }

    // ---- Failure policy ----------------------------------------------------------------------------

    private sealed class ThrowingParticipant(Func<Exception> make, string? writeFirst = null) : INoteWriteParticipant
    {
        public async Task OnNoteWrittenAsync(SqliteConnection connection, SqliteTransaction transaction, Note note, CancellationToken cancellationToken)
        {
            if (writeFirst is not null)
            {
                await using var cmd = connection.CreateCommand();
                cmd.Transaction = transaction;
                cmd.CommandText = writeFirst;
                await cmd.ExecuteNonQueryAsync(cancellationToken);
            }

            throw make();
        }

        public Task<DestroyExpansion> ExpandDestroySetAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> ids, string? purgingEntryId, CancellationToken cancellationToken) =>
            Task.FromResult(new DestroyExpansion([.. ids], [], []));

        public Task OnNotesDestroyedAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> destroyed, IReadOnlyCollection<string> detached, IReadOnlyCollection<string> databases, CancellationToken cancellationToken) =>
            Task.CompletedTask;

        public Task<IReadOnlySet<string>> FindOwnedNotesAsync(SqliteConnection connection, SqliteTransaction? transaction, IReadOnlyCollection<string> noteIds, CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlySet<string>>(new HashSet<string>());
    }

    [Fact]
    public async Task A_participant_that_throws_leaves_the_note_write_committed_and_sets_the_repair_flag()
    {
        await using var kit = new NoteStoreKit();
        await SeedRowAsync(kit);
        Assert.Null(await kit.TextAsync(RepairKeySql));
        kit.Notes.AttachParticipant(new ThrowingParticipant(() => new InvalidOperationException("boom"), "UPDATE DatabaseRows SET Title = 'half written'"));
        var note = (await kit.StoredNotesAsync())["row-0"];

        var result = await kit.Notes.CommitAsync("row-0", [TextBlock("kept")], note.Ver, "r1");

        Assert.Equal(NoteCommitOutcome.Applied, result.Outcome);
        var stored = (await kit.StoredNotesAsync())["row-0"];
        Assert.Equal(note.Ver + 1, stored.Ver);
        Assert.Equal("kept", stored.Blocks![0].Content);
        Assert.Equal("Row 0", (await ProjectionAsync(kit, "row-0")).Title);
        Assert.Equal("true", await kit.TextAsync(RepairKeySql));
        var logged = Assert.Single(kit.Logger.Errors);
        Assert.Contains("row-0", logged);
        Assert.DoesNotContain("kept", logged);
    }

    [Fact]
    public async Task A_participant_that_throws_during_a_batch_create_does_not_fail_the_create()
    {
        await using var kit = new NoteStoreKit();
        await kit.Databases.InitializeAsync();
        kit.Notes.AttachParticipant(new ThrowingParticipant(() => new InvalidOperationException("boom")));

        var made = await kit.Notes.WriteSharedAsync(write => write.CreateNotesAsync([NewNote("a"), NewNote("b")]));

        Assert.True(made.IsSuccess);
        Assert.Equal(["a", "b"], (await kit.StoredNotesAsync()).Keys.Order());
        Assert.Equal(2, kit.Logger.Errors.Count);
        Assert.Equal("true", await kit.TextAsync(RepairKeySql));
    }

    [Fact]
    public async Task A_cancellation_from_the_participant_propagates_and_rolls_everything_back()
    {
        await using var kit = new NoteStoreKit();
        await SeedRowAsync(kit);
        using var cts = new CancellationTokenSource();
        kit.Notes.AttachParticipant(new ThrowingParticipant(
            () =>
            {
                cts.Cancel();
                return new OperationCanceledException();
            },
            "UPDATE DatabaseRows SET Title = 'half written'"));
        var note = (await kit.StoredNotesAsync())["row-0"];

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            kit.Notes.CommitAsync("row-0", [TextBlock("lost")], note.Ver, "r1", cts.Token));

        var stored = (await kit.StoredNotesAsync())["row-0"];
        Assert.Equal(note.Ver, stored.Ver);
        Assert.NotEqual("lost", stored.Blocks?.FirstOrDefault()?.Content);
        Assert.Equal("Row 0", (await ProjectionAsync(kit, "row-0")).Title);
        Assert.Null(await kit.TextAsync(RepairKeySql));
        Assert.Empty(kit.Logger.Errors);
    }

    [Fact]
    public async Task A_cancellation_the_caller_did_not_ask_for_is_a_failure_of_the_participant_only()
    {
        await using var kit = new NoteStoreKit();
        await SeedRowAsync(kit);
        kit.Notes.AttachParticipant(new ThrowingParticipant(() => new OperationCanceledException(), "UPDATE DatabaseRows SET Title = 'half written'"));
        var note = (await kit.StoredNotesAsync())["row-0"];

        var result = await kit.Notes.CommitAsync("row-0", [TextBlock("kept")], note.Ver, "r1");

        Assert.Equal(NoteCommitOutcome.Applied, result.Outcome);
        Assert.Equal("kept", (await kit.StoredNotesAsync())["row-0"].Blocks![0].Content);
        Assert.Equal("Row 0", (await ProjectionAsync(kit, "row-0")).Title);
        Assert.Equal("true", await kit.TextAsync(RepairKeySql));
        Assert.Contains("row-0", Assert.Single(kit.Logger.Errors));
    }

    [Fact]
    public async Task A_participant_that_breaks_its_savepoint_surfaces_its_own_exception_and_writes_nothing()
    {
        await using var kit = new NoteStoreKit();
        await SeedRowAsync(kit);
        kit.Notes.AttachParticipant(new ThrowingParticipant(() => new InvalidOperationException("boom"), "RELEASE note_participant"));
        var note = (await kit.StoredNotesAsync())["row-0"];

        var thrown = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            kit.Notes.CommitAsync("row-0", [TextBlock("lost")], note.Ver, "r1"));

        Assert.Equal("boom", thrown.Message);
        var stored = (await kit.StoredNotesAsync())["row-0"];
        Assert.Equal(note.Ver, stored.Ver);
        Assert.NotEqual("lost", stored.Blocks?.FirstOrDefault()?.Content);
        Assert.Null(await kit.TextAsync(RepairKeySql));
        Assert.Empty(kit.Logger.Errors);
    }

    [Fact]
    public async Task With_no_participant_attached_a_write_behaves_as_it_always_did()
    {
        await using var kit = new NoteStoreKit();

        var put = await kit.Notes.PutAsync(NewNote("a", "A"));

        Assert.Equal(NoteCommitOutcome.Applied, put.Outcome);
        Assert.Null(kit.Notes.Participant);
        Assert.Empty(kit.Logger.Errors);
    }

    [Fact]
    public async Task Initializing_the_database_store_attaches_the_participant_once_the_tables_exist()
    {
        await using var kit = new NoteStoreKit();
        Assert.Null(kit.Notes.Participant);

        await kit.Databases.InitializeAsync();

        Assert.NotNull(kit.Notes.Participant);
        Assert.Equal(1, await kit.ScalarAsync("SELECT COUNT(*) FROM sqlite_master WHERE name = 'Databases'"));
    }
}
