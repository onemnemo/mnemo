using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Flashcards.Trash;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Sync.Adapters;
using Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;
using Mnemo.Infrastructure.Services.Trash;

namespace Mnemo.Infrastructure.Services.Library;

// The folder rows and the items of all three kinds are marked in one transaction so a capture or restore is never half done.
// Each module's rows change through its own folder primitives.
public sealed class LibraryFolderTrashSource : ITrashSource
{
    public const string TrashKind = "library-folder";

    private readonly LibraryStore _store;
    private readonly NoteCommitStore _notes;
    private readonly ILoggerService? _logger;

    /// <param name="store">The library the folders live in.</param>
    /// <param name="notes">The note store. Its participant is read on every call because it is attached after
    /// start-up.</param>
    public LibraryFolderTrashSource(LibraryStore store, NoteCommitStore notes, ILoggerService? logger = null)
    {
        _store = store;
        _notes = notes;
        _logger = logger;
    }

    /// <inheritdoc />
    public string Kind => TrashKind;

    /// <summary>
    /// Trashing or restoring a folder also changes the notes, decks, cards and maps in it. All of them are hinted.
    /// </summary>
    private void HintItems()
    {
        _store.HintAfterCommit(NoteSyncAdapter.KindName);
        _store.HintAfterCommit(MindmapSyncAdapter.KindName);
        foreach (var kind in FlashcardSyncKinds.Rows)
            _store.HintAfterCommit(kind);
        _store.HintAfterCommit(FlashcardSyncKinds.ReviewDay);
    }

    /// <inheritdoc />
    public Task<TrashSnapshot?> PrepareAsync(string itemId, CancellationToken cancellationToken = default) =>
        // Preparing only reads so it runs on a read connection with no transaction and never waits for the writer.
        _store.ReadAsync<TrashSnapshot?>(async (conn, ct) =>
        {
            var root = await ReadRootAsync(conn, null, itemId, entryId: null, ct).ConfigureAwait(false);
            if (root is null)
                return null;

            var subtree = await ReadSubtreeAsync(conn, null, itemId, entryId: null, ct).ConfigureAwait(false);
            var contained =
                await NoteCommitStore.CountLiveNotesInAsync(conn, null, _notes.Participant, subtree, ct).ConfigureAwait(false)
                + await FlashcardFolderTrash.CountLiveDecksInAsync(conn, null, itemId, ct).ConfigureAwait(false)
                + await MindmapStore.CountLiveMapsInAsync(conn, null, itemId, ct).ConfigureAwait(false);

            return new TrashSnapshot(root.Value.Name, root.Value.Origin, contained);
        }, cancellationToken);

    /// <inheritdoc />
    public Task<TrashSnapshot?> CaptureAsync(string itemId, string entryId, CancellationToken cancellationToken = default) =>
        _store.WriteAsync<TrashSnapshot?>(async (conn, tx, ct) =>
        {
            HintItems();
            var root = await ReadRootAsync(conn, tx, itemId, entryId, ct).ConfigureAwait(false);
            if (root is null)
                return null;

            // The walk stops at a folder another entry already holds so one delete never takes rows
            // out from under another. Its own marks are walked through so a repeated capture can finish
            // a run that was interrupted halfway.
            var subtree = await ReadSubtreeAsync(conn, tx, itemId, entryId, ct).ConfigureAwait(false);
            await TrashSql.MarkAsync(conn, tx, "LibraryFolders", [.. subtree], entryId, ct).ConfigureAwait(false);

            var held = await LibraryFolderSql.FolderIdsHeldByAsync(conn, tx, entryId, ct).ConfigureAwait(false);
            var contained =
                await NoteCommitStore.HoldNotesInAsync(conn, tx, _notes.Participant, held, entryId, ct).ConfigureAwait(false)
                + await FlashcardFolderTrash.HoldDecksAsync(conn, tx, entryId, ct).ConfigureAwait(false)
                + await MindmapStore.HoldMapsAsync(conn, tx, entryId, ct).ConfigureAwait(false);

            return new TrashSnapshot(root.Value.Name, root.Value.Origin, contained);
        }, cancellationToken);

    /// <inheritdoc />
    public Task<TrashRestore> RestoreAsync(
        string entryId,
        TrashRestoreTarget? target = null,
        CancellationToken cancellationToken = default) =>
        // A folder can sit at the library root and never needs a target chosen.
        _store.WriteAsync(async (conn, tx, ct) =>
        {
            HintItems();
            string rootId;
            string? parentId;
            string? liveParentId;
            string? liveParentName;
            bool parentHeld;

            await using (var read = conn.CreateCommand())
            {
                read.Transaction = tx;
                // The entry's root folder is the one whose parent this entry does not also hold.
                read.CommandText = """
                    SELECT f.Id, f.ParentId, live.Id, live.Name, held.Id FROM LibraryFolders f
                    LEFT JOIN LibraryFolders live ON live.Id = f.ParentId AND live.TrashId IS NULL
                    LEFT JOIN LibraryFolders held ON held.Id = f.ParentId AND held.TrashId IS NOT NULL
                    WHERE f.TrashId = $entry
                      AND (f.ParentId IS NULL
                           OR f.ParentId NOT IN (SELECT Id FROM LibraryFolders WHERE TrashId = $entry))
                    LIMIT 1;
                    """;
                read.Parameters.AddWithValue("$entry", entryId);

                await using var reader = await read.ExecuteReaderAsync(ct).ConfigureAwait(false);
                if (!await reader.ReadAsync(ct).ConfigureAwait(false))
                    return new TrashRestore(TrashRestoreOutcome.Missing);

                rootId = reader.GetString(0);
                parentId = reader.IsDBNull(1) ? null : reader.GetString(1);
                liveParentId = reader.IsDBNull(2) ? null : reader.GetString(2);
                liveParentName = reader.IsDBNull(3) ? null : reader.GetString(3);
                parentHeld = !reader.IsDBNull(4);
            }

            if (parentHeld || await FlashcardTrashContents.HeldByIndependentFactAsync(conn, tx, entryId, ct).ConfigureAwait(false))
                return new TrashRestore(TrashRestoreOutcome.BlockedByContainer);

            var rooted = parentId is not null && liveParentId is null;
            if (rooted)
            {
                await using var reparent = conn.CreateCommand();
                reparent.Transaction = tx;
                reparent.CommandText = "UPDATE LibraryFolders SET ParentId = NULL WHERE Id = $id;";
                reparent.Parameters.AddWithValue("$id", rootId);
                await reparent.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
            }

            await NoteCommitStore.ReleaseNotesAsync(conn, tx, _notes.Participant, [entryId], ct).ConfigureAwait(false);
            await FlashcardFolderTrash.RestoreDecksAsync(conn, tx, entryId, ct).ConfigureAwait(false);
            await MindmapStore.RestoreMapsAsync(conn, tx, entryId, ct).ConfigureAwait(false);
            await TrashSql.ClearMarksAsync(conn, tx, "LibraryFolders", [entryId], ct).ConfigureAwait(false);

            return rooted
                ? new TrashRestore(TrashRestoreOutcome.Rooted)
                : new TrashRestore(TrashRestoreOutcome.Restored, liveParentId, liveParentName);
        }, cancellationToken);

    /// <inheritdoc />
    public async Task<TrashPurge> PurgeAsync(string entryId, CancellationToken cancellationToken = default)
    {
        NoteCommitStore.NoteDestruction? destruction = null;
        var purge = await _store.WriteAsync(async (conn, tx, ct) =>
        {
            HintItems();
            List<string> blocking;
            await using (var read = conn.CreateCommand())
            {
                read.Transaction = tx;
                // A subfolder another entry holds would be left pointing at a parent that is gone so
                // that entry has to be dealt with first.
                read.CommandText = """
                    SELECT DISTINCT child.TrashId FROM LibraryFolders child
                    WHERE child.ParentId IN (SELECT Id FROM LibraryFolders WHERE TrashId = $entry)
                      AND child.TrashId IS NOT NULL
                      AND child.TrashId <> $entry;
                    """;
                read.Parameters.AddWithValue("$entry", entryId);
                blocking = await TrashSql.ReadStringsAsync(read, ct).ConfigureAwait(false);
            }

            blocking.AddRange(await FlashcardFolderTrash.BlockingEntryIdsAsync(conn, tx, entryId, ct).ConfigureAwait(false));
            if (blocking.Count > 0)
                return TrashPurge.Blocked([.. blocking.Distinct()]);

            // A live subfolder under a held folder is not something the library can produce. Lifting
            // it keeps the rule that permanent deletion only ever destroys what the entry itself holds.
            await TrashSql.ExecuteForEntryAsync(
                conn,
                tx,
                """
                UPDATE LibraryFolders SET ParentId = NULL
                WHERE TrashId IS NULL
                  AND ParentId IN (SELECT Id FROM LibraryFolders WHERE TrashId = $entry);
                """,
                entryId,
                ct).ConfigureAwait(false);

            destruction = await NoteCommitStore.PurgeNotesAsync(conn, tx, _notes.Participant, entryId, ct).ConfigureAwait(false);
            await FlashcardFolderTrash.PurgeDecksAsync(conn, tx, entryId, _logger, ct).ConfigureAwait(false);
            await MindmapStore.PurgeMapsAsync(conn, tx, entryId, ct).ConfigureAwait(false);
            await TrashSql.ExecuteForEntryAsync(
                conn, tx, "DELETE FROM LibraryFolders WHERE TrashId = $entry;", entryId, ct).ConfigureAwait(false);

            return TrashPurge.Done();
        }, cancellationToken).ConfigureAwait(false);

        _notes.AnnouncePurge(destruction);
        return purge;
    }

    /// <inheritdoc />
    public Task<bool> HoldsAsync(string entryId, CancellationToken cancellationToken = default) =>
        _store.ReadAsync((conn, ct) =>
            TrashSql.HoldsAsync(conn, "LibraryFolders", [], entryId, ct), cancellationToken);

    /// <inheritdoc />
    public Task<IReadOnlyCollection<string>> HeldEntryIdsAsync(CancellationToken cancellationToken = default) =>
        _store.ReadAsync((conn, ct) =>
            TrashSql.HeldEntryIdsAsync(conn, "LibraryFolders", [], ct), cancellationToken);

    /// <inheritdoc />
    public Task ReleaseAsync(IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken = default) =>
        _store.WriteAsync(async (conn, tx, ct) =>
        {
            HintItems();
            await NoteCommitStore.ReleaseNotesAsync(conn, tx, _notes.Participant, entryIds, ct).ConfigureAwait(false);
            await FlashcardFolderTrash.ReleaseDecksAsync(conn, tx, entryIds, ct).ConfigureAwait(false);
            await MindmapStore.ReleaseMapsAsync(conn, tx, entryIds, ct).ConfigureAwait(false);
            await TrashSql.ClearMarksAsync(conn, tx, "LibraryFolders", entryIds, ct).ConfigureAwait(false);
            return true;
        }, cancellationToken);

    private static async Task<(string Name, string? Origin)?> ReadRootAsync(
        SqliteConnection conn, SqliteTransaction? tx, string folderId, string? entryId, CancellationToken ct)
    {
        await using var read = conn.CreateCommand();
        read.Transaction = tx;
        // Reading the entry's own mark as well as a live row is what lets a second capture of the same
        // entry report what it already took rather than find nothing.
        read.CommandText = $"""
            SELECT f.Name, p.Name FROM LibraryFolders f
            LEFT JOIN LibraryFolders p ON p.Id = f.ParentId AND p.TrashId IS NULL
            WHERE f.Id = $id AND (f.TrashId IS NULL{(entryId is null ? string.Empty : " OR f.TrashId = $entry")});
            """;
        read.Parameters.AddWithValue("$id", folderId);
        if (entryId is not null)
            read.Parameters.AddWithValue("$entry", entryId);

        await using var reader = await read.ExecuteReaderAsync(ct).ConfigureAwait(false);
        if (!await reader.ReadAsync(ct).ConfigureAwait(false))
            return null;

        return (reader.IsDBNull(0) ? string.Empty : reader.GetString(0), reader.IsDBNull(1) ? null : reader.GetString(1));
    }

    private static async Task<HashSet<string>> ReadSubtreeAsync(
        SqliteConnection conn, SqliteTransaction? tx, string rootId, string? entryId, CancellationToken ct)
    {
        await using var walk = conn.CreateCommand();
        walk.Transaction = tx;
        walk.CommandText = $"""
            {(entryId is null ? LibraryFolderSql.LiveSubtreeSql : LibraryFolderSql.EntrySubtreeSql)}
            SELECT Id FROM Subtree;
            """;
        walk.Parameters.AddWithValue("$id", rootId);
        if (entryId is not null)
            walk.Parameters.AddWithValue("$entry", entryId);
        return [.. await TrashSql.ReadStringsAsync(walk, ct).ConfigureAwait(false)];
    }
}
