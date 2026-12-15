using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Infrastructure.Storage;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>A folder entry marks its folders and their notes under one entry id. The note half checks for a folder with that id.</summary>
public sealed partial class NoteCommitStore : INoteTrashStore
{
    public const string NoteTrashKey = "notes_trash";

    private static bool Returned(TrashRestore restore) =>
        restore.Outcome is TrashRestoreOutcome.Restored or TrashRestoreOutcome.Rooted;

    public Task<IReadOnlyDictionary<string, string>> HeldNoteIdsAsync(CancellationToken cancellationToken = default) =>
        ReadMapAsync(NoteTrashKey, cancellationToken);

    public async Task<IReadOnlyDictionary<string, string>> HeldFolderIdsAsync(CancellationToken cancellationToken = default)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await using var connection = new SqliteConnection(_connectionString);
        await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
        return await LibraryFolderSql.HeldFolderIdsAsync(connection, null, cancellationToken).ConfigureAwait(false);
    }

    public Task<TrashSnapshot?> PrepareNoteAsync(string noteId, CancellationToken cancellationToken = default) =>
        WriteAsync(async (conn, tx, ct) =>
        {
            var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
            return held.ContainsKey(noteId)
                ? null
                : await NoteSnapshotAsync(conn, tx, noteId, ct).ConfigureAwait(false);
        }, cancellationToken);

    public Task<TrashSnapshot?> CaptureNoteAsync(string noteId, string entryId, CancellationToken cancellationToken = default) =>
        WriteAsync(async (conn, tx, ct) =>
        {
            var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);

            // A repeat capture by the same entry gives the same answer so a retried delete takes effect once.
            if (held.TryGetValue(noteId, out var owner) && owner != entryId)
                return null;

            var snapshot = await NoteSnapshotAsync(conn, tx, noteId, ct).ConfigureAwait(false);
            if (snapshot is null)
                return null;

            held[noteId] = entryId;
            await WriteValueAsync(conn, tx, NoteTrashKey, held, ct).ConfigureAwait(false);
            HintNote(noteId);
            return snapshot;
        }, snapshot => snapshot is null ? null : (NoteChangeKind.Deleted, noteId, 0), cancellationToken);

    public async Task<TrashRestore> RestoreNoteAsync(string entryId, CancellationToken cancellationToken = default)
    {
        string? rewritten = null;
        var restore = await WriteAsync(async (conn, tx, ct) =>
        {
            var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
            var noteId = held.FirstOrDefault(pair => pair.Value == entryId).Key;
            if (noteId is null)
                return new TrashRestore(TrashRestoreOutcome.Missing);

            var stored = await ReadStoredAsync(conn, tx, noteId, ct).ConfigureAwait(false);
            if (stored is null)
            {
                // Clears the mark so the ledger never points at a row that is gone.
                held.Remove(noteId);
                await WriteValueAsync(conn, tx, NoteTrashKey, held, ct).ConfigureAwait(false);
                return new TrashRestore(TrashRestoreOutcome.Missing);
            }

            var placement = await ResolvePlacementAsync(conn, tx, stored.Note.FolderId, ct).ConfigureAwait(false);
            if (placement.Outcome == TrashRestoreOutcome.BlockedByContainer)
                return new TrashRestore(TrashRestoreOutcome.BlockedByContainer);

            if (placement.Outcome == TrashRestoreOutcome.Rooted)
            {
                stored.Note.FolderId = null;
                await WriteStoredAsync(conn, tx, noteId, stored, ct).ConfigureAwait(false);
                await NotifyNoteWrittenAsync(conn, tx, stored, null, ct).ConfigureAwait(false);
                rewritten = noteId;
            }

            held.Remove(noteId);
            await WriteValueAsync(conn, tx, NoteTrashKey, held, ct).ConfigureAwait(false);
            HintNote(noteId);

            return placement.Outcome == TrashRestoreOutcome.Rooted
                ? new TrashRestore(TrashRestoreOutcome.Rooted)
                : new TrashRestore(TrashRestoreOutcome.Restored, placement.FolderId, placement.FolderName);
        }, cancellationToken).ConfigureAwait(false);

        if (rewritten is not null)
            NotesChanged?.Invoke(rewritten);

        if (Returned(restore))
            Raise(NoteChangeKind.Library, null, 0);

        return restore;
    }

    public Task PurgeNoteAsync(string entryId, CancellationToken cancellationToken = default) =>
        WriteAsync(async (conn, tx, ct) =>
        {
            foreach (var noteId in await PurgeNotesAsync(conn, tx, entryId, ct).ConfigureAwait(false))
                HintNote(noteId);
            return true;
        }, cancellationToken);

    public async Task<bool> NoteHoldsAsync(string entryId, CancellationToken cancellationToken = default)
    {
        var notes = await ReadMapAsync(NoteTrashKey, cancellationToken).ConfigureAwait(false);
        if (!notes.Values.Contains(entryId))
            return false;

        return !(await ReadFolderEntryIdsAsync(cancellationToken).ConfigureAwait(false)).Contains(entryId);
    }

    public async Task<IReadOnlyCollection<string>> HeldNoteEntryIdsAsync(CancellationToken cancellationToken = default)
    {
        var notes = await ReadMapAsync(NoteTrashKey, cancellationToken).ConfigureAwait(false);
        var folderEntries = await ReadFolderEntryIdsAsync(cancellationToken).ConfigureAwait(false);
        return notes.Values.Where(entry => !folderEntries.Contains(entry)).ToHashSet(StringComparer.Ordinal);
    }

    public Task ReleaseNotesAsync(IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken = default) =>
        WriteAsync(async (conn, tx, ct) =>
        {
            foreach (var noteId in await ClearMarksAsync(conn, tx, NoteTrashKey, entryIds, ct).ConfigureAwait(false))
                HintNote(noteId);
            return true;
        }, cancellationToken);

    internal static async Task<int> CountLiveNotesInAsync(
        SqliteConnection conn, SqliteTransaction? tx, IReadOnlySet<string> folderIds, CancellationToken ct)
    {
        if (!await HasNotesAsync(conn, tx, ct).ConfigureAwait(false))
            return 0;

        var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
        return (await LiveNotesFiledInAsync(conn, tx, folderIds, held, ct).ConfigureAwait(false)).Count;
    }

    /// <summary>A note another entry holds is left alone.</summary>
    internal static async Task<int> HoldNotesInAsync(
        SqliteConnection conn, SqliteTransaction tx, IReadOnlySet<string> folderIds, string entryId, CancellationToken ct)
    {
        if (!await HasNotesAsync(conn, tx, ct).ConfigureAwait(false))
            return 0;

        var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
        foreach (var noteId in await LiveNotesFiledInAsync(conn, tx, folderIds, held, ct).ConfigureAwait(false))
            held[noteId] = entryId;

        await WriteValueAsync(conn, tx, NoteTrashKey, held, ct).ConfigureAwait(false);
        return held.Values.Count(owner => owner == entryId);
    }

    private static async Task<List<string>> LiveNotesFiledInAsync(
        SqliteConnection conn,
        SqliteTransaction? tx,
        IReadOnlySet<string> folderIds,
        IReadOnlyDictionary<string, string> held,
        CancellationToken ct)
    {
        var filed = new List<string>();
        foreach (var noteId in await ListNoteIdsAsync(conn, tx, ct).ConfigureAwait(false))
        {
            if (held.ContainsKey(noteId))
                continue;

            var note = (await ReadStoredAsync(conn, tx, noteId, ct).ConfigureAwait(false))?.Note;
            if (note?.FolderId is not null && folderIds.Contains(note.FolderId))
                filed.Add(noteId);
        }

        return filed;
    }

    internal static async Task RestoreNotesAsync(
        SqliteConnection conn, SqliteTransaction tx, string entryId, CancellationToken ct)
    {
        if (await HasNotesAsync(conn, tx, ct).ConfigureAwait(false))
            await ClearMarksAsync(conn, tx, NoteTrashKey, [entryId], ct).ConfigureAwait(false);
    }

    internal static async Task ReleaseNotesAsync(
        SqliteConnection conn, SqliteTransaction tx, IReadOnlyCollection<string> entryIds, CancellationToken ct)
    {
        if (await HasNotesAsync(conn, tx, ct).ConfigureAwait(false))
            await ClearMarksAsync(conn, tx, NoteTrashKey, entryIds, ct).ConfigureAwait(false);
    }

    /// <summary>
    /// Destroys the notes the entry holds and everything the participant adds to them, with their index entries and
    /// commit marks. Returns the destroyed notes.
    /// </summary>
    internal static async Task<List<string>> PurgeNotesAsync(
        SqliteConnection conn, SqliteTransaction tx, string entryId, CancellationToken ct)
    {
        if (!await HasNotesAsync(conn, tx, ct).ConfigureAwait(false))
            return [];

        var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
        var noteIds = held.Where(pair => pair.Value == entryId).Select(pair => pair.Key).ToList();
        if (noteIds.Count == 0)
            return noteIds;

        await DestroyNoteRowsAsync(conn, tx, noteIds, ct).ConfigureAwait(false);
        foreach (var noteId in noteIds)
            held.Remove(noteId);
        await WriteValueAsync(conn, tx, NoteTrashKey, held, ct).ConfigureAwait(false);
        return noteIds;
    }

    /// <summary>The table is missing on a database no note was ever written to.</summary>
    private static Task<bool> HasNotesAsync(SqliteConnection conn, SqliteTransaction? tx, CancellationToken ct) =>
        SqliteCommands.TableExistsAsync(conn, tx, "Storage", ct);

    private static async Task<(TrashRestoreOutcome Outcome, string? FolderId, string? FolderName)> ResolvePlacementAsync(
        SqliteConnection conn, SqliteTransaction tx, string? folderId, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(folderId))
            return (TrashRestoreOutcome.Restored, null, null);

        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT Name, TrashId FROM LibraryFolders WHERE Id = $id;";
        cmd.Parameters.AddWithValue("$id", folderId);
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        if (!await reader.ReadAsync(ct).ConfigureAwait(false))
            return (TrashRestoreOutcome.Rooted, null, null);

        return reader.IsDBNull(1)
            ? (TrashRestoreOutcome.Restored, folderId, reader.GetString(0))
            : (TrashRestoreOutcome.BlockedByContainer, null, null);
    }

    private static async Task<TrashSnapshot?> NoteSnapshotAsync(
        SqliteConnection conn, SqliteTransaction tx, string noteId, CancellationToken ct)
    {
        var note = (await ReadStoredAsync(conn, tx, noteId, ct).ConfigureAwait(false))?.Note;
        if (note is null)
            return null;

        var origin = await FolderNameAsync(conn, tx, note.FolderId, ct).ConfigureAwait(false);
        return new TrashSnapshot(note.Title, origin, 0);
    }

    /// <summary>Null when the folder is missing or held.</summary>
    private static async Task<string?> FolderNameAsync(
        SqliteConnection conn, SqliteTransaction tx, string? folderId, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(folderId))
            return null;

        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT Name FROM LibraryFolders WHERE Id = $id AND TrashId IS NULL;";
        cmd.Parameters.AddWithValue("$id", folderId);
        return await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false) as string;
    }

    private static async Task<List<string>> ListNoteIdsAsync(SqliteConnection conn, SqliteTransaction? tx, CancellationToken ct) =>
        await ReadValueAsync<List<string>>(conn, tx, IndexKey, ct).ConfigureAwait(false) ?? [];

    private static async Task DestroyNoteRowsAsync(
        SqliteConnection conn, SqliteTransaction tx, IReadOnlyCollection<string> noteIds, CancellationToken ct)
    {
        var index = await ReadValueAsync<List<string>>(conn, tx, IndexKey, ct).ConfigureAwait(false) ?? [];
        var changed = false;
        foreach (var noteId in noteIds)
        {
            changed |= index.Remove(noteId);
            await DeleteValueAsync(conn, tx, NoteKey(noteId), ct).ConfigureAwait(false);
            await DeleteValueAsync(conn, tx, CommitKey(noteId), ct).ConfigureAwait(false);
        }

        await DeleteBlockRowsAsync(conn, tx, noteIds, ct).ConfigureAwait(false);
        await DeleteHeightsAsync(conn, tx, noteIds, ct).ConfigureAwait(false);

        if (changed)
            await WriteValueAsync(conn, tx, IndexKey, index, ct).ConfigureAwait(false);
    }

    /// <summary>Releases every item the entries hold and returns their ids.</summary>
    private static async Task<List<string>> ClearMarksAsync(
        SqliteConnection conn, SqliteTransaction tx, string key, IReadOnlyCollection<string> entryIds, CancellationToken ct)
    {
        if (entryIds.Count == 0)
            return [];

        var map = await ReadMapAsync(conn, tx, key, ct).ConfigureAwait(false);
        var wanted = entryIds.ToHashSet(StringComparer.Ordinal);
        var removed = map.Where(pair => wanted.Contains(pair.Value)).Select(pair => pair.Key).ToList();
        if (removed.Count == 0)
            return removed;

        foreach (var id in removed)
            map.Remove(id);
        await WriteValueAsync(conn, tx, key, map, ct).ConfigureAwait(false);
        return removed;
    }

    private static async Task<Dictionary<string, string>> ReadMapAsync(
        SqliteConnection conn, SqliteTransaction? tx, string key, CancellationToken ct) =>
        await ReadValueAsync<Dictionary<string, string>>(conn, tx, key, ct).ConfigureAwait(false) ?? [];

    private async Task<HashSet<string>> ReadFolderEntryIdsAsync(CancellationToken cancellationToken)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await using var connection = new SqliteConnection(_connectionString);
        await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
        return await LibraryFolderSql.HeldFolderEntryIdsAsync(connection, null, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Reads off the writer so listings do not queue behind writes.</summary>
    private async Task<IReadOnlyDictionary<string, string>> ReadMapAsync(string key, CancellationToken cancellationToken)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await using var connection = new SqliteConnection(_connectionString);
        await connection.OpenAsync(cancellationToken).ConfigureAwait(false);

        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT Value FROM Storage WHERE Key = $key";
        cmd.Parameters.AddWithValue("$key", key);
        var value = await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) as string;
        if (value is null)
            return new Dictionary<string, string>(StringComparer.Ordinal);

        try
        {
            return JsonSerializer.Deserialize<Dictionary<string, string>>(value)
                ?? new Dictionary<string, string>(StringComparer.Ordinal);
        }
        catch (JsonException ex)
        {
            // An unreadable map is thrown and not skipped because skipping would show deleted items again.
            throw new InvalidOperationException($"The trash map '{key}' could not be read.", ex);
        }
    }

    /// <summary>The held note ids as one connection and transaction see them.</summary>
    internal static async Task<IReadOnlyDictionary<string, string>> ReadHeldNoteIdsAsync(
        SqliteConnection conn, SqliteTransaction tx, CancellationToken ct) =>
        await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);

    private static async Task<bool> IsNoteHeldAsync(
        SqliteConnection conn, SqliteTransaction tx, string noteId, CancellationToken ct)
    {
        var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
        return held.ContainsKey(noteId);
    }
}
