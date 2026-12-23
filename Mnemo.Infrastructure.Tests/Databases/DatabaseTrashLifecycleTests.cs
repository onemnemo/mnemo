using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Flashcards.Trash;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Mindmap.Trash;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Notes.Trash;
using Mnemo.Infrastructure.Services.Trash;
using Mnemo.Infrastructure.Tests.Flashcards;
using Mnemo.Infrastructure.Tests.Library;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>
/// Database notes going through the trash service: single note entries, expiry and folder entries,
/// on the real stores over one temp file.
/// </summary>
public sealed class DatabaseTrashLifecycleTests : IAsyncLifetime
{
    private static readonly DateTimeOffset Start = new(2026, 12, 2, 8, 0, 0, TimeSpan.Zero);

    private OldLayoutProfile _profile = null!;
    private LibraryStore _library = null!;
    private LibraryFolderService _folders = null!;
    private LibraryFolderTrashSource _folderSource = null!;
    private TrashService _trash = null!;
    private DatabaseStore _databases = null!;
    private TestTimeProvider _time = null!;

    public async Task InitializeAsync()
    {
        _profile = await OldLayoutProfile.CreateAsync(oldLayout: false);
        _library = new LibraryStore(_profile.Logger, _profile.Path);
        _folders = new LibraryFolderService(_library);
        _databases = new DatabaseStore(_profile.Notes, _profile.Logger);
        _time = new TestTimeProvider(Start);
        _folderSource = new LibraryFolderTrashSource(_library, _profile.Notes);
        _trash = new TrashService(
            new TrashStore(_profile.TrashDatabase),
            new TrashSourceRegistry([
                new NoteTrashSource(_profile.Notes),
                new FlashcardDeckTrashSource(_profile.Flashcards),
                new FlashcardFactTrashSource(_profile.Flashcards),
                new FlashcardCardTrashSource(_profile.Flashcards),
                new MindmapTrashSource(_profile.Maps),
                _folderSource,
            ]),
            _profile.Logger,
            time: _time);
    }

    public async Task DisposeAsync()
    {
        _trash.Dispose();
        await _library.DisposeAsync();
        await _profile.DisposeAsync();
    }

    private async Task<string> FolderAsync(string name) => (await _folders.CreateAsync(name, null)).Value!.Id;

    private async Task SeedAsync(string hostId, string databaseId, int rows, string? folderId = null, string rowPrefix = "row")
    {
        var host = new Note
        {
            NoteId = hostId,
            Title = "Host",
            FolderId = folderId,
            Blocks = [new Block { Type = BlockType.Database, Payload = new DatabasePayload(databaseId), Spans = [InlineSpan.Plain(string.Empty)] }],
        };
        var created = await _databases.CreateAsync(NoteStoreKit.NewDatabase("ignored", databaseId), host, NoteStoreKit.NewRows(rows, rowPrefix));
        Assert.True(created.IsSuccess, created.ErrorMessage);
    }

    private async Task<string> DeleteNoteAsync(string noteId) =>
        (await _trash.DeleteAsync([new TrashDeleteRequest(NoteTrashSource.TrashKind, noteId)])).Entries[0].Id;

    private async Task<string> DeleteFolderAsync(string folderId) =>
        (await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, folderId)])).Entries[0].Id;

    private Task ExpireAllAsync()
    {
        _time.AdvanceTo(Start.AddDays(40));
        return _trash.SweepExpiredAsync();
    }

    private Task<long> CountAsync(string sql, params (string Name, object? Value)[] parameters) => _profile.CountAsync(sql, parameters);

    private async Task<Dictionary<string, string>> HeldAsync() =>
        new(await _profile.Notes.HeldNoteIdsAsync());

    /// <summary>Puts a note into a held map under an entry the way an older build's folder capture could have.</summary>
    private async Task HoldUnderAsync(string noteId, string entryId)
    {
        var held = await HeldAsync();
        held[noteId] = entryId;
        await _profile.ExecAsync(
            "UPDATE Storage SET Value = $value WHERE Key = 'notes_trash';",
            ("$value", JsonSerializer.Serialize(held)));
    }

    private async Task AssertCorpusConsistentAsync()
    {
        var index = await _profile.ListAsync("SELECT value FROM json_each((SELECT Value FROM Storage WHERE Key = 'notes_index'));");
        foreach (var id in index)
            Assert.Equal(1, await CountAsync("SELECT COUNT(*) FROM Storage WHERE Key = $key;", ("$key", NoteCommitStore.NoteKey(id))));
        foreach (var id in (await HeldAsync()).Keys)
            Assert.Equal(1, await CountAsync("SELECT COUNT(*) FROM Storage WHERE Key = $key;", ("$key", NoteCommitStore.NoteKey(id))));
    }

    // ---- Row notes ---------------------------------------------------------------------------------

    [Fact]
    public async Task Purging_a_row_note_through_the_trash_service_removes_its_record_only()
    {
        await SeedAsync("host", "db-1", 3);
        var entry = await DeleteNoteAsync("row-0");

        var purged = await _trash.PurgeAsync(entry);

        Assert.True(purged.Purged);
        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM DatabaseRows WHERE NoteId = 'row-0';"));
        Assert.Equal(2, await CountAsync("SELECT COUNT(*) FROM DatabaseRows;"));
        Assert.Equal(["row-1", "row-2"], (await _databases.ListRowsAsync("db-1")).Select(r => r.NoteId).Order());
        await AssertCorpusConsistentAsync();
    }

    [Fact]
    public async Task A_row_note_in_the_trash_loses_its_record_when_its_entry_expires()
    {
        await SeedAsync("host", "db-1", 3);
        await DeleteNoteAsync("row-1");

        await ExpireAllAsync();

        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM DatabaseRows WHERE NoteId = 'row-1';"));
        Assert.Equal(2, await CountAsync("SELECT COUNT(*) FROM DatabaseRows;"));
        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM Storage WHERE Key = 'note_row-1';"));
        Assert.Equal(0, await _trash.CountAsync());
        await AssertCorpusConsistentAsync();
    }

    [Fact]
    public async Task A_folder_purge_that_holds_a_row_note_and_an_ordinary_note_removes_the_rows_record_and_leaves_the_others()
    {
        var folder = await FolderAsync("Work");
        await SeedAsync("host", "db-1", 3);
        await _profile.NoteAsync("plain", "Plain", folder);
        var entry = await DeleteFolderAsync(folder);
        await HoldUnderAsync("row-0", entry);

        var purged = await _trash.PurgeAsync(entry);

        Assert.True(purged.Purged);
        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM Storage WHERE Key IN ('note_plain', 'note_row-0');"));
        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM DatabaseRows WHERE NoteId = 'row-0';"));
        Assert.Equal(2, await CountAsync("SELECT COUNT(*) FROM DatabaseRows;"));
        Assert.Equal(1, await CountAsync("SELECT COUNT(*) FROM Databases;"));
        Assert.Equal(["row-1", "row-2"], (await _databases.ListRowsAsync("db-1")).Select(r => r.NoteId).Order());
        await AssertCorpusConsistentAsync();
    }

    [Fact]
    public async Task A_folder_entry_that_expires_with_a_host_destroys_the_rows_and_tells_the_library()
    {
        var folder = await FolderAsync("Work");
        await SeedAsync("host", "db-1", 3, folder);
        await _profile.NoteAsync("plain", "Plain", folder);
        await DeleteFolderAsync(folder);
        var changes = new List<NoteChange>();
        var announced = new List<string>();
        _profile.Notes.Changed += (_, change) => changes.Add(change);
        _profile.Notes.NotesChanged += announced.Add;

        await ExpireAllAsync();

        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM DatabaseRows;"));
        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM Databases;"));
        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM Storage WHERE Key IN ('note_host', 'note_plain', 'note_row-0', 'note_row-1', 'note_row-2');"));
        Assert.Empty(await HeldAsync());
        Assert.Empty(await _profile.ListAsync("SELECT value FROM json_each((SELECT Value FROM Storage WHERE Key = 'notes_index'));"));
        Assert.Contains(changes, change => change.Kind == NoteChangeKind.Library);
        Assert.Equal(["row-0", "row-1", "row-2"], announced.Where(id => id.StartsWith("row-", StringComparison.Ordinal)).Order());
        await AssertCorpusConsistentAsync();
    }

    // ---- Host purge --------------------------------------------------------------------------------

    [Fact]
    public async Task Purging_the_host_through_expiry_destroys_the_database_and_its_rows_and_the_asset_read_still_works()
    {
        await SeedAsync("host", "db-1", 3);
        await _profile.NoteAsync("plain", "Plain", null);
        await DeleteNoteAsync("host");

        await ExpireAllAsync();

        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM Databases;"));
        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM DatabaseRows;"));
        Assert.Equal(["plain"], await _profile.ListAsync("SELECT value FROM json_each((SELECT Value FROM Storage WHERE Key = 'notes_index'));"));
        Assert.Equal(1, await CountAsync("SELECT COUNT(*) FROM Storage WHERE Key LIKE 'note\\_%' ESCAPE '\\' AND Key NOT LIKE 'note\\_folder\\_%' ESCAPE '\\' AND Key <> 'notes_trash';"));
        await AssertCorpusConsistentAsync();

        // What the asset sweep reads: every indexed id loads.
        foreach (var id in await _profile.ListAsync("SELECT value FROM json_each((SELECT Value FROM Storage WHERE Key = 'notes_index'));"))
        {
            var note = await _profile.Storage.LoadAsync<Note>(NoteCommitStore.NoteKey(id));
            Assert.True(note.IsSuccess && note.Value is not null);
        }
    }

    [Fact]
    public async Task A_row_note_held_by_a_folder_entry_is_detached_when_the_host_is_purged()
    {
        var folder = await FolderAsync("Work");
        await SeedAsync("host", "db-1", 3);
        await _profile.NoteAsync("plain", "Plain", folder);
        var folderEntry = await DeleteFolderAsync(folder);
        await HoldUnderAsync("row-0", folderEntry);
        var hostEntry = await DeleteNoteAsync("host");

        var purged = await _trash.PurgeAsync(hostEntry);

        Assert.True(purged.Purged);
        Assert.Equal(1, await CountAsync("SELECT COUNT(*) FROM Storage WHERE Key = 'note_row-0';"));
        Assert.Equal(folderEntry, (await HeldAsync())["row-0"]);
        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM DatabaseRows;"));
        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM Databases;"));
        await AssertCorpusConsistentAsync();

        var restored = Assert.Single(await _trash.RestoreAsync([folderEntry]));

        Assert.Equal(TrashRestoreOutcome.Restored, restored.Outcome);
        Assert.DoesNotContain("row-0", (await HeldAsync()).Keys);
        Assert.Equal(2, await CountAsync("SELECT COUNT(*) FROM Storage WHERE Key IN ('note_row-0', 'note_plain');"));
        Assert.Null(await _databases.GetRowDatabaseIdAsync("row-0"));
    }

    [Fact]
    public async Task A_row_note_held_by_its_own_entry_survives_the_host_purge_and_restores_as_an_ordinary_note()
    {
        await SeedAsync("host", "db-1", 2);
        var rowEntry = await DeleteNoteAsync("row-0");
        var hostEntry = await DeleteNoteAsync("host");

        Assert.True((await _trash.PurgeAsync(hostEntry)).Purged);

        Assert.Equal(1, await CountAsync("SELECT COUNT(*) FROM Storage WHERE Key = 'note_row-0';"));
        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM Storage WHERE Key = 'note_row-1';"));
        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM DatabaseRows;"));

        var restored = Assert.Single(await _trash.RestoreAsync([rowEntry]));

        Assert.True(restored.Outcome is TrashRestoreOutcome.Restored or TrashRestoreOutcome.Rooted);
        Assert.Empty(await HeldAsync());
        Assert.Null(await _databases.GetRowDatabaseIdAsync("row-0"));
        await AssertCorpusConsistentAsync();
    }

    // ---- Folder trash ------------------------------------------------------------------------------

    [Fact]
    public async Task A_database_moved_out_of_a_folder_keeps_its_rows_when_the_folder_is_trashed_and_expires()
    {
        var folder = await FolderAsync("Old");
        await SeedAsync("host", "db-1", 3, folder);
        await _profile.NoteAsync("plain", "Plain", folder);
        var host = (await _profile.Storage.LoadAsync<Note>(NoteCommitStore.NoteKey("host"))).Value!;
        host.FolderId = null;
        await _profile.Notes.PutAsync(host);

        await DeleteFolderAsync(folder);
        Assert.DoesNotContain(await HeldAsync(), pair => pair.Key.StartsWith("row-", StringComparison.Ordinal) || pair.Key == "host");
        Assert.Contains("plain", (await HeldAsync()).Keys);

        await ExpireAllAsync();

        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM Storage WHERE Key = 'note_plain';"));
        Assert.Equal(3, await CountAsync("SELECT COUNT(*) FROM DatabaseRows;"));
        Assert.Equal(3, (await _databases.ListRowsAsync("db-1")).Count);
        Assert.True(await _databases.IsLiveAsync("db-1"));
        await AssertCorpusConsistentAsync();
    }

    [Fact]
    public async Task A_host_trashed_alone_and_then_its_folder_leaves_its_rows_out_of_the_folder_entry()
    {
        var folder = await FolderAsync("Work");
        await SeedAsync("host", "db-1", 3, folder);
        await _profile.NoteAsync("plain", "Plain", folder);
        var hostEntry = await DeleteNoteAsync("host");

        Assert.False(await _databases.IsLiveAsync("db-1"));
        var folderEntry = await DeleteFolderAsync(folder);

        var held = await HeldAsync();
        Assert.Equal(hostEntry, held["host"]);
        Assert.Equal(folderEntry, held["plain"]);
        Assert.DoesNotContain(held, pair => pair.Key.StartsWith("row-", StringComparison.Ordinal));

        var folderRestore = Assert.Single(await _trash.RestoreAsync([folderEntry]));
        Assert.Equal(TrashRestoreOutcome.Restored, folderRestore.Outcome);
        var hostRestore = Assert.Single(await _trash.RestoreAsync([hostEntry]));
        Assert.Equal(TrashRestoreOutcome.Restored, hostRestore.Outcome);

        Assert.True(await _databases.IsLiveAsync("db-1"));
        Assert.Equal(["row-0", "row-1", "row-2"], (await _databases.ListRowsAsync("db-1")).Select(r => r.NoteId).Order());
    }

    [Fact]
    public async Task A_page_takes_its_sub_pages_but_not_its_rows_or_what_is_under_them()
    {
        await SeedAsync("host", "db-1", 2);
        await SaveUnderAsync("child", "host");
        await SaveUnderAsync("row-child", "row-0");

        var entry = await DeleteNoteAsync("host");

        Assert.Equal(["child", "host"], (await HeldAsync()).Keys.Order());
        Assert.Equal(1, (await _trash.ListAsync(new TrashListQuery(Limit: 10))).Entries[0].Entry.ContainedCount);

        Assert.Equal(TrashRestoreOutcome.Restored, Assert.Single(await _trash.RestoreAsync([entry])).Outcome);
        Assert.Empty(await HeldAsync());
        Assert.Equal(["row-0", "row-1"], (await _databases.ListRowsAsync("db-1")).Select(r => r.NoteId).Order());
    }

    [Fact]
    public async Task A_deleted_row_takes_the_pages_under_it()
    {
        await SeedAsync("host", "db-1", 2);
        await SaveUnderAsync("row-child", "row-0");

        var entry = await DeleteNoteAsync("row-0");

        Assert.Equal(["row-0", "row-child"], (await HeldAsync()).Keys.Order());
        await _trash.RestoreAsync([entry]);
        Assert.Empty(await HeldAsync());
    }

    private async Task SaveUnderAsync(string noteId, string parentId)
    {
        var put = await _profile.Notes.PutAsync(new Note { NoteId = noteId, Title = noteId, ParentNoteId = parentId });
        Assert.Equal(NoteCommitOutcome.Applied, put.Outcome);
    }

    [Fact]
    public async Task The_confirm_count_and_the_capture_leave_row_notes_out()
    {
        var folder = await FolderAsync("Work");
        await SeedAsync("host", "db-1", 3, folder);
        await _profile.NoteAsync("plain", "Plain", folder);

        var snapshot = await _folderSource.PrepareAsync(folder);

        Assert.Equal(2, snapshot!.ContainedCount);

        var entry = await DeleteFolderAsync(folder);

        var held = await HeldAsync();
        Assert.Equal(["host", "plain"], held.Keys.Order());
        Assert.All(held.Values, owner => Assert.Equal(entry, owner));
        Assert.Equal(2, (await _trash.ListAsync(new TrashListQuery(Limit: 10))).Entries[0].Entry.ContainedCount);
    }

    // ---- Fail closed -------------------------------------------------------------------------------

    [Fact]
    public async Task A_folder_source_over_a_store_with_no_participant_refuses_to_count_hold_or_purge_while_database_records_exist()
    {
        var folder = await FolderAsync("Work");
        await SeedAsync("host", "db-1", 2, folder);
        await using var bare = new NoteCommitStore(_profile.Logger, _profile.Path);
        var source = new LibraryFolderTrashSource(_library, bare);

        await Assert.ThrowsAsync<InvalidOperationException>(() => source.PrepareAsync(folder));
        await Assert.ThrowsAsync<InvalidOperationException>(() => source.CaptureAsync(folder, "e1"));

        Assert.Empty(await HeldAsync());
        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM LibraryFolders WHERE TrashId IS NOT NULL;"));

        var other = await FolderAsync("Other");
        await _profile.NoteAsync("plain", "Plain", other);
        var entry = await DeleteFolderAsync(other);

        await Assert.ThrowsAsync<InvalidOperationException>(() => source.PurgeAsync(entry));

        Assert.Equal(entry, (await HeldAsync())["plain"]);
        Assert.Equal(1, await CountAsync("SELECT COUNT(*) FROM Storage WHERE Key = 'note_plain';"));
        Assert.Equal(1, await CountAsync("SELECT COUNT(*) FROM LibraryFolders WHERE TrashId = $entry;", ("$entry", entry)));
    }

    [Fact]
    public async Task A_failing_participant_leaves_the_trash_entry_held_and_a_later_purge_succeeds()
    {
        await SeedAsync("host", "db-1", 3);
        var entry = await DeleteNoteAsync("host");
        var real = _profile.Notes.Participant!;
        _profile.Notes.AttachParticipant(new ThrowOnExpand(real));

        await Assert.ThrowsAsync<InvalidOperationException>(() => _trash.PurgeAsync(entry));

        Assert.Equal(1, await _trash.CountAsync());
        Assert.Equal(entry, (await HeldAsync())["host"]);
        Assert.Equal(3, await CountAsync("SELECT COUNT(*) FROM DatabaseRows;"));
        Assert.Equal(4, await CountAsync("SELECT COUNT(*) FROM Storage WHERE Key LIKE 'note\\_%' ESCAPE '\\' AND Key NOT LIKE 'note\\_folder\\_%' ESCAPE '\\' AND Key <> 'notes_trash';"));

        _profile.Notes.AttachParticipant(real);
        Assert.True((await _trash.PurgeAsync(entry)).Purged);

        Assert.Equal(0, await CountAsync("SELECT COUNT(*) FROM DatabaseRows;"));
        Assert.Equal(0, await _trash.CountAsync());
    }

    private sealed class ThrowOnExpand(INoteWriteParticipant inner) : INoteWriteParticipant
    {
        public Task OnNoteWrittenAsync(Microsoft.Data.Sqlite.SqliteConnection connection, Microsoft.Data.Sqlite.SqliteTransaction transaction, Note note, CancellationToken cancellationToken) =>
            inner.OnNoteWrittenAsync(connection, transaction, note, cancellationToken);

        public Task<DestroyExpansion> ExpandDestroySetAsync(Microsoft.Data.Sqlite.SqliteConnection connection, Microsoft.Data.Sqlite.SqliteTransaction transaction, IReadOnlyCollection<string> ids, string? purgingEntryId, CancellationToken cancellationToken) =>
            throw new InvalidOperationException("expansion failed");

        public Task OnNotesDestroyedAsync(Microsoft.Data.Sqlite.SqliteConnection connection, Microsoft.Data.Sqlite.SqliteTransaction transaction, IReadOnlyCollection<string> destroyed, IReadOnlyCollection<string> detached, IReadOnlyCollection<string> databases, CancellationToken cancellationToken) =>
            inner.OnNotesDestroyedAsync(connection, transaction, destroyed, detached, databases, cancellationToken);

        public Task<IReadOnlySet<string>> FindOwnedNotesAsync(Microsoft.Data.Sqlite.SqliteConnection connection, Microsoft.Data.Sqlite.SqliteTransaction? transaction, IReadOnlyCollection<string> noteIds, CancellationToken cancellationToken) =>
            inner.FindOwnedNotesAsync(connection, transaction, noteIds, cancellationToken);
    }
}
