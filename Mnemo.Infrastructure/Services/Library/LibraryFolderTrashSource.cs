using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Flashcards.Trash;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;

namespace Mnemo.Infrastructure.Services.Library;

/// <summary>
/// The trash's view of one library folder. Deleting a folder takes its subfolders and every note, deck
/// and mind map filed in any of them under one entry, and restoring brings the same arrangement back.
/// </summary>
/// <remarks>
/// The folder rows and the items of all three kinds are marked on one connection in one transaction,
/// so a capture or a restore is never half done across modules. Each module's own rows are touched
/// through that module's folder primitives rather than its writer.
/// </remarks>
public sealed class LibraryFolderTrashSource : ITrashSource
{
    /// <summary>The ledger kind a deleted library folder is filed under.</summary>
    public const string TrashKind = "library-folder";

    private readonly LibraryStore _store;
    private readonly ILoggerService? _logger;

    public LibraryFolderTrashSource(LibraryStore store, ILoggerService? logger = null)
    {
        _store = store;
        _logger = logger;
    }

    /// <summary>Preparing only reads, so it runs on a read connection with no transaction and never waits for the writer.</summary>
    private static readonly SqliteTransaction NoTransaction = null!;

    /// <inheritdoc />
    public string Kind => TrashKind;

    /// <inheritdoc />
    public Task<TrashSnapshot?> PrepareAsync(string itemId, CancellationToken cancellationToken = default) =>
        _store.ReadAsync<TrashSnapshot?>(async (conn, ct) =>
        {
            var root = await ReadRootAsync(conn, NoTransaction, itemId, entryId: null, ct).ConfigureAwait(false);
            if (root is null)
                return null;

            var subtree = await ReadSubtreeAsync(conn, NoTransaction, itemId, entryId: null, ct).ConfigureAwait(false);
            var contained =
                await NoteCommitStore.CountLiveNotesInAsync(conn, NoTransaction, subtree, ct).ConfigureAwait(false)
                + await FlashcardFolderTrash.CountLiveDecksInAsync(conn, NoTransaction, itemId, ct).ConfigureAwait(false)
                + await MindmapStore.CountLiveMapsInAsync(conn, NoTransaction, itemId, ct).ConfigureAwait(false);

            return new TrashSnapshot(root.Value.Name, root.Value.Origin, contained);
        }, cancellationToken);

    /// <inheritdoc />
    public Task<TrashSnapshot?> CaptureAsync(string itemId, string entryId, CancellationToken cancellationToken = default) =>
        _store.WriteAsync<TrashSnapshot?>(async (conn, tx, ct) =>
        {
            var root = await ReadRootAsync(conn, tx, itemId, entryId, ct).ConfigureAwait(false);
            if (root is null)
                return null;

            // The walk stops at a folder another entry already holds, so one delete never takes rows
            // out from under another. Its own marks are walked through, which is what lets a repeated
            // capture finish a run that was interrupted halfway.
            var subtree = await ReadSubtreeAsync(conn, tx, itemId, entryId, ct).ConfigureAwait(false);
            await FlashcardTrashSql.MarkAsync(conn, tx, "LibraryFolders", [.. subtree], entryId, ct).ConfigureAwait(false);

            var held = await ReadHeldFolderIdsAsync(conn, tx, entryId, ct).ConfigureAwait(false);
            var contained =
                await NoteCommitStore.HoldNotesInAsync(conn, tx, held, entryId, ct).ConfigureAwait(false)
                + await FlashcardFolderTrash.HoldDecksAsync(conn, tx, entryId, ct).ConfigureAwait(false)
                + await MindmapStore.HoldMapsAsync(conn, tx, entryId, ct).ConfigureAwait(false);

            return new TrashSnapshot(root.Value.Name, root.Value.Origin, contained);
        }, cancellationToken);

    /// <inheritdoc />
    public Task<TrashRestore> RestoreAsync(
        string entryId,
        TrashRestoreTarget? target = null,
        CancellationToken cancellationToken = default) =>
        // A folder can sit at the library root, so it never needs somewhere chosen for it.
        _store.WriteAsync(async (conn, tx, ct) =>
        {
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

            // The folder this one sat in is in the trash as well, so it comes back once that does.
            if (parentHeld)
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

            await NoteCommitStore.RestoreNotesAsync(conn, tx, entryId, ct).ConfigureAwait(false);
            await FlashcardFolderTrash.RestoreDecksAsync(conn, tx, entryId, ct).ConfigureAwait(false);
            await MindmapStore.RestoreMapsAsync(conn, tx, entryId, ct).ConfigureAwait(false);
            await FlashcardTrashSql.ClearMarksAsync(conn, tx, "LibraryFolders", [entryId], ct).ConfigureAwait(false);

            return rooted
                ? new TrashRestore(TrashRestoreOutcome.Rooted)
                : new TrashRestore(TrashRestoreOutcome.Restored, liveParentId, liveParentName);
        }, cancellationToken);

    /// <inheritdoc />
    public Task<TrashPurge> PurgeAsync(string entryId, CancellationToken cancellationToken = default) =>
        _store.WriteAsync(async (conn, tx, ct) =>
        {
            List<string> blocking;
            await using (var read = conn.CreateCommand())
            {
                read.Transaction = tx;
                // A subfolder another entry holds would be left pointing at a parent that is gone, so
                // that entry has to be dealt with first.
                read.CommandText = """
                    SELECT DISTINCT child.TrashId FROM LibraryFolders child
                    WHERE child.ParentId IN (SELECT Id FROM LibraryFolders WHERE TrashId = $entry)
                      AND child.TrashId IS NOT NULL
                      AND child.TrashId <> $entry;
                    """;
                read.Parameters.AddWithValue("$entry", entryId);
                blocking = await FlashcardTrashSql.ReadStringsAsync(read, ct).ConfigureAwait(false);
            }

            blocking.AddRange(await FlashcardFolderTrash.BlockingEntryIdsAsync(conn, tx, entryId, ct).ConfigureAwait(false));
            if (blocking.Count > 0)
                return TrashPurge.Blocked([.. blocking.Distinct()]);

            // A live subfolder under a held folder is not something the library can produce. Lifting
            // it keeps the rule that permanent deletion only ever destroys what the entry itself holds.
            await FlashcardTrashSql.ExecuteForEntryAsync(
                conn,
                tx,
                """
                UPDATE LibraryFolders SET ParentId = NULL
                WHERE TrashId IS NULL
                  AND ParentId IN (SELECT Id FROM LibraryFolders WHERE TrashId = $entry);
                """,
                entryId,
                ct).ConfigureAwait(false);

            await NoteCommitStore.PurgeNotesAsync(conn, tx, entryId, ct).ConfigureAwait(false);
            await FlashcardFolderTrash.PurgeDecksAsync(conn, tx, entryId, _logger, ct).ConfigureAwait(false);
            await MindmapStore.PurgeMapsAsync(conn, tx, entryId, ct).ConfigureAwait(false);
            await FlashcardTrashSql.ExecuteForEntryAsync(
                conn, tx, "DELETE FROM LibraryFolders WHERE TrashId = $entry;", entryId, ct).ConfigureAwait(false);

            return TrashPurge.Done();
        }, cancellationToken);

    /// <inheritdoc />
    public Task<bool> HoldsAsync(string entryId, CancellationToken cancellationToken = default) =>
        _store.ReadAsync((conn, ct) =>
            FlashcardTrashSql.HoldsAsync(conn, "LibraryFolders", [], entryId, ct), cancellationToken);

    /// <inheritdoc />
    public Task<IReadOnlyCollection<string>> HeldEntryIdsAsync(CancellationToken cancellationToken = default) =>
        _store.ReadAsync((conn, ct) =>
            FlashcardTrashSql.HeldEntryIdsAsync(conn, "LibraryFolders", [], ct), cancellationToken);

    /// <inheritdoc />
    public Task ReleaseAsync(IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken = default) =>
        _store.WriteAsync(async (conn, tx, ct) =>
        {
            await NoteCommitStore.ReleaseNotesAsync(conn, tx, entryIds, ct).ConfigureAwait(false);
            await FlashcardFolderTrash.ReleaseDecksAsync(conn, tx, entryIds, ct).ConfigureAwait(false);
            await MindmapStore.ReleaseMapsAsync(conn, tx, entryIds, ct).ConfigureAwait(false);
            await FlashcardTrashSql.ClearMarksAsync(conn, tx, "LibraryFolders", entryIds, ct).ConfigureAwait(false);
            return true;
        }, cancellationToken);

    private static async Task<(string Name, string? Origin)?> ReadRootAsync(
        SqliteConnection conn, SqliteTransaction tx, string folderId, string? entryId, CancellationToken ct)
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
        SqliteConnection conn, SqliteTransaction tx, string rootId, string? entryId, CancellationToken ct)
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
        return [.. await FlashcardTrashSql.ReadStringsAsync(walk, ct).ConfigureAwait(false)];
    }

    private static async Task<HashSet<string>> ReadHeldFolderIdsAsync(
        SqliteConnection conn, SqliteTransaction tx, string entryId, CancellationToken ct)
    {
        await using var read = conn.CreateCommand();
        read.Transaction = tx;
        read.CommandText = "SELECT Id FROM LibraryFolders WHERE TrashId = $entry;";
        read.Parameters.AddWithValue("$entry", entryId);
        return [.. await FlashcardTrashSql.ReadStringsAsync(read, ct).ConfigureAwait(false)];
    }
}
