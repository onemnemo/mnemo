using System.Diagnostics;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Sync.Adapters;
using Xunit.Abstractions;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>
/// Purging notes that belong to databases, through the real note store on a temp file: a row note
/// takes its record with it, a host takes its database and rows, and a failure destroys nothing.
/// </summary>
public sealed class DatabasePurgeTests(ITestOutputHelper output)
{
    private static Note HostNote(string id, string databaseId)
    {
        var note = NewNote(id, "Host");
        note.Blocks =
        [
            new Block
            {
                Type = BlockType.Database,
                Payload = new DatabasePayload(databaseId),
                Spans = [InlineSpan.Plain(string.Empty)],
            },
        ];
        return note;
    }

    private static async Task SeedAsync(NoteStoreKit kit, string hostId, string databaseId, int rows, string rowPrefix = "row")
    {
        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", databaseId), HostNote(hostId, databaseId), NewRows(rows, rowPrefix));
        Assert.True(created.IsSuccess, created.ErrorMessage);
    }

    private static Task<long> CountAsync(NoteStoreKit kit, string table) =>
        kit.ScalarAsync($"SELECT COUNT(*) FROM {table}");

    private static Task<long> StoredNoteCountAsync(NoteStoreKit kit) =>
        kit.ScalarAsync("SELECT COUNT(*) FROM Storage WHERE Key LIKE 'note\\_%' ESCAPE '\\' AND Key NOT LIKE 'note\\_folder\\_%' ESCAPE '\\' AND Key <> 'notes_trash'");

    /// <summary>Every id in the index and the held map must have a note row, which is what the asset sweep reads.</summary>
    private static async Task AssertCorpusConsistentAsync(NoteStoreKit kit)
    {
        var stored = await kit.StoredNotesAsync();
        foreach (var id in await kit.IndexAsync())
            Assert.True(stored.ContainsKey(id), $"notes_index holds {id} but no note row exists");
        foreach (var id in await kit.Notes.HeldNoteIdsAsync())
            Assert.True(stored.ContainsKey(id.Key), $"notes_trash holds {id.Key} but no note row exists");
        Assert.Equal(stored.Count, await StoredNoteCountAsync(kit));
    }

    private static (string, string?) NoteHint(string id) => (NoteSyncAdapter.KindName, id);

    [Fact]
    public async Task Purging_a_row_note_removes_its_record_and_leaves_the_other_rows()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", 3);
        await kit.Notes.CaptureNoteAsync("row-1", "e1");

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Equal(0, await kit.ScalarAsync("SELECT COUNT(*) FROM DatabaseRows WHERE NoteId = 'row-1'"));
        Assert.Equal(2, await CountAsync(kit, "DatabaseRows"));
        Assert.Equal(1, await CountAsync(kit, "Databases"));
        Assert.DoesNotContain("row-1", await kit.IndexAsync());
        Assert.DoesNotContain("row-1", (await kit.StoredNotesAsync()).Keys);
        Assert.Equal(["row-0", "row-2"], (await kit.Databases.ListRowsAsync("db-1")).Select(r => r.NoteId).Order());
        await AssertCorpusConsistentAsync(kit);
    }

    [Fact]
    public async Task Purging_the_host_destroys_the_database_its_rows_and_their_notes_and_hints_every_id()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", 3);
        await kit.Notes.PutAsync(NewNote("other"));
        await kit.Notes.CaptureNoteAsync("host", "e1");
        kit.Hints.Clear();
        kit.Changes.Clear();

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Equal(0, await CountAsync(kit, "Databases"));
        Assert.Equal(0, await CountAsync(kit, "DatabaseRows"));
        Assert.Equal(["other"], (await kit.StoredNotesAsync()).Keys.Order());
        Assert.Equal(["other"], await kit.IndexAsync());
        Assert.Empty(await kit.Notes.HeldNoteIdsAsync());
        await AssertCorpusConsistentAsync(kit);

        var hinted = kit.Hints.Seen.ToHashSet();
        foreach (var id in new[] { "host", "row-0", "row-1", "row-2" })
            Assert.Contains(NoteHint(id), hinted);
        Assert.Contains(kit.Changes, change => change.Kind == NoteChangeKind.Library);
    }

    [Fact]
    public async Task Purging_a_host_saved_as_block_rows_removes_its_block_rows_and_heights()
    {
        await using var kit = new NoteStoreKit(blockRows: true);
        await SeedAsync(kit, "host", "db-1", 2);
        // A new database writes its host whole. Its next body save stores it as block rows.
        var host = (await kit.Notes.LoadAsync("host")).Value!;
        Assert.Equal(NoteCommitOutcome.Applied, (await kit.Notes.CommitAsync("host", host.Blocks!, host.Ver, "rows")).Outcome);
        // A row note with a body of its own, so the purge has to clear rows for the widened set too.
        var row = (await kit.Notes.LoadAsync("row-0")).Value!;
        Block[] rowBody = [new Block { Type = BlockType.Text, Spans = [InlineSpan.Plain("row body")] }];
        Assert.Equal(NoteCommitOutcome.Applied, (await kit.Notes.CommitAsync("row-0", rowBody, row.Ver, "row-rows")).Outcome);
        Assert.Equal(2, await kit.ScalarAsync("SELECT COUNT(*) FROM NoteBlockOrder WHERE NoteId IN ('host', 'row-0')"));
        await kit.Notes.PutAsync(HostNote("other", "db-2"));
        foreach (var id in new[] { "host", "row-0", "other" })
        {
            var sid = (await kit.Notes.LoadAsync(id)).Value!.Blocks![0].Sid!;
            Assert.True(await kit.Notes.WriteBlockHeightsAsync(id, 1, 640, [new(sid, 1, 20)], 1));
        }
        await kit.Notes.CaptureNoteAsync("host", "e1");

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Equal(["other"], (await kit.StoredNotesAsync()).Keys.Order());
        Assert.Equal("other", await kit.TextAsync("SELECT group_concat(NoteId) FROM (SELECT DISTINCT NoteId FROM NoteBlocks)"));
        Assert.Equal("other", await kit.TextAsync("SELECT group_concat(NoteId) FROM (SELECT DISTINCT NoteId FROM NoteBlockOrder)"));
        Assert.Equal("other", await kit.TextAsync("SELECT group_concat(NoteId) FROM (SELECT DISTINCT NoteId FROM NoteBlockHeights)"));
        await AssertCorpusConsistentAsync(kit);
    }

    [Fact]
    public async Task A_purge_that_destroys_no_rows_sends_no_library_notice()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("plain"));
        await kit.Notes.CaptureNoteAsync("plain", "e1");
        kit.Changes.Clear();

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.DoesNotContain(kit.Changes, change => change.Kind == NoteChangeKind.Library);
    }

    [Fact]
    public async Task A_row_note_held_by_its_own_entry_is_detached_when_the_host_is_purged_and_restores_as_an_ordinary_note()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", 3);
        await kit.Notes.CaptureNoteAsync("row-0", "own");
        await kit.Notes.CaptureNoteAsync("host", "e-host");

        await kit.Notes.PurgeNoteAsync("e-host");

        var stored = await kit.StoredNotesAsync();
        Assert.Equal(["row-0"], stored.Keys.Order());
        Assert.Equal("own", (await kit.Notes.HeldNoteIdsAsync())["row-0"]);
        Assert.Equal(0, await CountAsync(kit, "DatabaseRows"));
        Assert.Equal(0, await CountAsync(kit, "Databases"));
        await AssertCorpusConsistentAsync(kit);

        var restore = await kit.Notes.RestoreNoteAsync("own");

        Assert.True(restore.Outcome is Mnemo.Core.Models.Trash.TrashRestoreOutcome.Restored or Mnemo.Core.Models.Trash.TrashRestoreOutcome.Rooted);
        Assert.Empty(await kit.Notes.HeldNoteIdsAsync());
        Assert.Null(await kit.Databases.GetRowDatabaseIdAsync("row-0"));
        Assert.Equal(["row-0"], await kit.IndexAsync());
    }

    [Fact]
    public async Task A_row_note_held_by_the_entry_being_purged_is_destroyed_with_it()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", 2);
        await kit.Notes.CaptureNoteAsync("row-0", "shared");
        await kit.Notes.CaptureNoteAsync("host", "shared");

        await kit.Notes.PurgeNoteAsync("shared");

        Assert.Empty(await kit.StoredNotesAsync());
        Assert.Equal(0, await CountAsync(kit, "DatabaseRows"));
        Assert.Empty(await kit.Notes.HeldNoteIdsAsync());
    }

    [Fact]
    public async Task Purging_a_host_destroys_the_databases_hosted_by_its_row_notes_too()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", 2);
        var inner = await kit.Databases.CreateAsync(NewDatabase("row-1", "db-2"), null, NewRows(2, "inner"));
        Assert.True(inner.IsSuccess, inner.ErrorMessage);
        await kit.Notes.PutAsync(NewNote("other"));
        Assert.Equal(6, await StoredNoteCountAsync(kit));
        await kit.Notes.CaptureNoteAsync("host", "e1");

        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Equal(0, await CountAsync(kit, "Databases"));
        Assert.Equal(0, await CountAsync(kit, "DatabaseRows"));
        Assert.Equal(["other"], (await kit.StoredNotesAsync()).Keys.Order());
        await AssertCorpusConsistentAsync(kit);
    }

    [Fact]
    public async Task Two_databases_whose_rows_host_each_other_are_destroyed_and_the_purge_ends()
    {
        await using var kit = new NoteStoreKit();
        await kit.Databases.InitializeAsync();
        await kit.Notes.PutAsync(NewNote("x"));
        await kit.Notes.PutAsync(NewNote("y"));
        await kit.Notes.PutAsync(NewNote("other"));
        await kit.ExecAsync("INSERT INTO Databases (Id, HostNoteId, Placement, CreatedAt, UpdatedAt) VALUES ('a', 'x', 'page', '2026-12-02T00:00:00.0000000+00:00', '2026-12-02T00:00:00.0000000+00:00')");
        await kit.ExecAsync("INSERT INTO Databases (Id, HostNoteId, Placement, CreatedAt, UpdatedAt) VALUES ('b', 'y', 'page', '2026-12-02T00:00:00.0000000+00:00', '2026-12-02T00:00:00.0000000+00:00')");
        await kit.ExecAsync("INSERT INTO DatabaseRows (NoteId, DatabaseId, SortKey, UpdatedAt) VALUES ('y', 'a', 'a', '2026-12-02T00:00:00.0000000+00:00')");
        await kit.ExecAsync("INSERT INTO DatabaseRows (NoteId, DatabaseId, SortKey, UpdatedAt) VALUES ('x', 'b', 'a', '2026-12-02T00:00:00.0000000+00:00')");
        await kit.Notes.CaptureNoteAsync("x", "e1");

        await kit.Notes.PurgeNoteAsync("e1").WaitAsync(TimeSpan.FromSeconds(30));

        Assert.Equal(["other"], (await kit.StoredNotesAsync()).Keys.Order());
        Assert.Equal(0, await CountAsync(kit, "Databases"));
        Assert.Equal(0, await CountAsync(kit, "DatabaseRows"));
        await AssertCorpusConsistentAsync(kit);
    }

    [Fact]
    public async Task A_hard_delete_of_a_host_destroys_its_rows_and_still_refuses_a_held_note()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", 2);
        await kit.Notes.PutAsync(NewNote("kept"));
        await kit.Notes.CaptureNoteAsync("kept", "e1");
        kit.Hints.Clear();
        kit.Changes.Clear();

        Assert.False(await kit.Notes.DeleteAsync("kept"));
        Assert.True(await kit.Notes.DeleteAsync("host"));

        Assert.Equal(["kept"], (await kit.StoredNotesAsync()).Keys.Order());
        Assert.Equal(0, await CountAsync(kit, "Databases"));
        Assert.Equal(0, await CountAsync(kit, "DatabaseRows"));
        Assert.Contains(NoteHint("row-0"), kit.Hints.Seen);
        Assert.Contains(kit.Changes, change => change.Kind == NoteChangeKind.Library);
        await AssertCorpusConsistentAsync(kit);
    }

    [Fact]
    public async Task A_hard_delete_of_a_host_keeps_a_row_note_a_trash_entry_holds_and_drops_its_record()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", 3);
        await kit.Notes.CaptureNoteAsync("row-0", "own");

        Assert.True(await kit.Notes.DeleteAsync("host"));

        Assert.Equal(["row-0"], (await kit.StoredNotesAsync()).Keys.Order());
        Assert.Equal("own", (await kit.Notes.HeldNoteIdsAsync())["row-0"]);
        Assert.Equal(0, await CountAsync(kit, "DatabaseRows"));
        Assert.Equal(0, await CountAsync(kit, "Databases"));
        await AssertCorpusConsistentAsync(kit);
    }

    [Fact]
    public async Task A_hard_delete_of_a_row_note_removes_its_record()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", 2);

        Assert.True(await kit.Notes.DeleteAsync("row-0"));

        Assert.Equal(1, await CountAsync(kit, "DatabaseRows"));
        Assert.Equal(0, await kit.ScalarAsync("SELECT COUNT(*) FROM DatabaseRows WHERE NoteId = 'row-0'"));
    }

    // ---- Fail closed -------------------------------------------------------------------------------

    private sealed class FailingExpansion(INoteWriteParticipant inner, Func<Exception> make) : INoteWriteParticipant
    {
        public Task OnNoteWrittenAsync(SqliteConnection connection, SqliteTransaction transaction, Note note, CancellationToken cancellationToken) =>
            inner.OnNoteWrittenAsync(connection, transaction, note, cancellationToken);

        public Task<DestroyExpansion> ExpandDestroySetAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> ids, string? purgingEntryId, CancellationToken cancellationToken) =>
            throw make();

        public Task OnNotesDestroyedAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> destroyed, IReadOnlyCollection<string> detached, IReadOnlyCollection<string> databases, CancellationToken cancellationToken) =>
            inner.OnNotesDestroyedAsync(connection, transaction, destroyed, detached, databases, cancellationToken);

        public Task<IReadOnlySet<string>> FindOwnedNotesAsync(SqliteConnection connection, SqliteTransaction? transaction, IReadOnlyCollection<string> noteIds, CancellationToken cancellationToken) =>
            inner.FindOwnedNotesAsync(connection, transaction, noteIds, cancellationToken);
    }

    private sealed class FailingCleanup(INoteWriteParticipant inner) : INoteWriteParticipant
    {
        public Task OnNoteWrittenAsync(SqliteConnection connection, SqliteTransaction transaction, Note note, CancellationToken cancellationToken) =>
            inner.OnNoteWrittenAsync(connection, transaction, note, cancellationToken);

        public Task<DestroyExpansion> ExpandDestroySetAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> ids, string? purgingEntryId, CancellationToken cancellationToken) =>
            inner.ExpandDestroySetAsync(connection, transaction, ids, purgingEntryId, cancellationToken);

        public Task OnNotesDestroyedAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> destroyed, IReadOnlyCollection<string> detached, IReadOnlyCollection<string> databases, CancellationToken cancellationToken) =>
            throw new InvalidOperationException("cleanup failed");

        public Task<IReadOnlySet<string>> FindOwnedNotesAsync(SqliteConnection connection, SqliteTransaction? transaction, IReadOnlyCollection<string> noteIds, CancellationToken cancellationToken) =>
            inner.FindOwnedNotesAsync(connection, transaction, noteIds, cancellationToken);
    }

    [Fact]
    public async Task A_throwing_expansion_fails_the_purge_and_leaves_every_note_and_record_in_place()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", 3);
        await kit.Notes.CaptureNoteAsync("host", "e1");
        var real = kit.Notes.Participant!;
        kit.Notes.AttachParticipant(new FailingExpansion(real, () => new InvalidOperationException("expansion failed")));

        await Assert.ThrowsAsync<InvalidOperationException>(() => kit.Notes.PurgeNoteAsync("e1"));

        Assert.Equal(4, (await kit.StoredNotesAsync()).Count);
        Assert.Equal(4, (await kit.IndexAsync()).Count);
        Assert.Equal("e1", (await kit.Notes.HeldNoteIdsAsync())["host"]);
        Assert.Equal(1, await CountAsync(kit, "Databases"));
        Assert.Equal(3, await CountAsync(kit, "DatabaseRows"));

        kit.Notes.AttachParticipant(real);
        await kit.Notes.PurgeNoteAsync("e1");

        Assert.Empty(await kit.StoredNotesAsync());
        Assert.Equal(0, await CountAsync(kit, "DatabaseRows"));
    }

    [Fact]
    public async Task A_throwing_cleanup_rolls_the_destroyed_notes_back()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", 3);
        await kit.Notes.CaptureNoteAsync("host", "e1");
        var real = kit.Notes.Participant!;
        kit.Notes.AttachParticipant(new FailingCleanup(real));

        await Assert.ThrowsAsync<InvalidOperationException>(() => kit.Notes.PurgeNoteAsync("e1"));

        Assert.Equal(4, (await kit.StoredNotesAsync()).Count);
        Assert.Equal(4, (await kit.IndexAsync()).Count);
        Assert.Equal("e1", (await kit.Notes.HeldNoteIdsAsync())["host"]);
        Assert.Equal(3, await CountAsync(kit, "DatabaseRows"));
        await AssertCorpusConsistentAsync(kit);
    }

    [Fact]
    public async Task A_store_with_no_participant_refuses_to_purge_while_database_records_exist()
    {
        await using var kit = new NoteStoreKit();
        await SeedAsync(kit, "host", "db-1", 2);
        await kit.Notes.CaptureNoteAsync("row-0", "e1");
        await using var bare = new NoteCommitStore(kit.Logger, kit.DatabasePath);
        Assert.Null(bare.Participant);

        await Assert.ThrowsAsync<InvalidOperationException>(() => bare.PurgeNoteAsync("e1"));
        await Assert.ThrowsAsync<InvalidOperationException>(() => bare.DeleteAsync("row-1"));

        Assert.Equal(3, (await kit.StoredNotesAsync()).Count);
        Assert.Equal(2, await CountAsync(kit, "DatabaseRows"));
        Assert.Equal("e1", (await kit.Notes.HeldNoteIdsAsync())["row-0"]);
    }

    [Fact]
    public async Task A_store_with_no_participant_purges_as_before_while_the_database_tables_are_empty()
    {
        await using var kit = new NoteStoreKit();
        await kit.Databases.InitializeAsync();
        await kit.Notes.PutAsync(NewNote("plain"));
        await kit.Notes.CaptureNoteAsync("plain", "e1");
        await using var bare = new NoteCommitStore(kit.Logger, kit.DatabasePath);

        await bare.PurgeNoteAsync("e1");

        Assert.Empty(await kit.StoredNotesAsync());
    }

    // ---- Timed -------------------------------------------------------------------------------------

    [Fact]
    public async Task Purging_a_host_with_ten_thousand_rows_destroys_them_all()
    {
        await using var kit = new NoteStoreKit();
        const int rows = 10_000;
        await SeedAsync(kit, "host", "db-1", rows);
        await kit.Notes.PutAsync(NewNote("other"));
        Assert.Equal(rows, await CountAsync(kit, "DatabaseRows"));
        Assert.Equal(rows + 2, await StoredNoteCountAsync(kit));
        Assert.Equal(rows + 2, (await kit.IndexAsync()).Count);
        await kit.Notes.CaptureNoteAsync("host", "e1");
        kit.Hints.Clear();

        var watch = Stopwatch.StartNew();
        await kit.Notes.PurgeNoteAsync("e1");
        watch.Stop();
        output.WriteLine($"Purge of a host with {rows} rows: {watch.ElapsedMilliseconds} ms");

        Assert.Equal(0, await CountAsync(kit, "DatabaseRows"));
        Assert.Equal(0, await CountAsync(kit, "Databases"));
        Assert.Equal(1, await StoredNoteCountAsync(kit));
        Assert.Equal(["other"], await kit.IndexAsync());
        Assert.Empty(await kit.Notes.HeldNoteIdsAsync());
        var hinted = kit.Hints.Seen.Where(h => h.Kind == NoteSyncAdapter.KindName).Select(h => h.Id).ToHashSet();
        Assert.Equal(rows + 1, hinted.Count(id => id is not null && (id == "host" || id.StartsWith("row-", StringComparison.Ordinal))));
    }
}
