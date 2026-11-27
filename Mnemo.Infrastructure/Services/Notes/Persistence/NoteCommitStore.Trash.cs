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

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>
/// The trash half of the note writer.
/// </summary>
/// <remarks>
/// <para>
/// A held note is recorded in a map beside the library, keyed by the note and valued with the trash
/// entry holding it. Everything else about the row is left exactly as it was, so restoring is one map
/// entry going away and a recovered note is the same note rather than a re-imported copy.
/// </para>
/// <para>
/// A folder entry marks the folders in <c>LibraryFolders</c> and every note filed in them under the
/// same entry id. That makes a note's mark ambiguous on its own, so the note half tells the two apart
/// by asking whether any folder carries the same id: a folder capture always marks at least one
/// folder, an ordinary note capture never does.
/// </para>
/// </remarks>
public sealed partial class NoteCommitStore : INoteTrashStore
{
    /// <summary>The storage key of the map from held note to the entry holding it.</summary>
    public const string NoteTrashKey = "notes_trash";

    // ---- Notes -----------------------------------------------------------------------------------

    public Task<IReadOnlyDictionary<string, string>> HeldNoteIdsAsync(CancellationToken cancellationToken = default) =>
        ReadMapAsync(NoteTrashKey, cancellationToken);

    public async Task<IReadOnlyDictionary<string, string>> HeldFolderIdsAsync(CancellationToken cancellationToken = default)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var held = new Dictionary<string, string>(StringComparer.Ordinal);
        await using var connection = new SqliteConnection(_connectionString);
        await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT Id, TrashId FROM LibraryFolders WHERE TrashId IS NOT NULL;";
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            held[reader.GetString(0)] = reader.GetString(1);
        return held;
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

            // A second capture of the same entry answers the same way rather than finding nothing,
            // which is what makes a retried delete land once.
            if (held.TryGetValue(noteId, out var owner) && owner != entryId)
                return null;

            var snapshot = await NoteSnapshotAsync(conn, tx, noteId, ct).ConfigureAwait(false);
            if (snapshot is null)
                return null;

            held[noteId] = entryId;
            await WriteValueAsync(conn, tx, NoteTrashKey, held, ct).ConfigureAwait(false);
            return snapshot;
        }, cancellationToken);

    public async Task<TrashRestore> RestoreNoteAsync(string entryId, CancellationToken cancellationToken = default)
    {
        string? rewritten = null;
        var restore = await WriteAsync(async (conn, tx, ct) =>
        {
            var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
            var noteId = held.FirstOrDefault(pair => pair.Value == entryId).Key;
            if (noteId is null)
                return new TrashRestore(TrashRestoreOutcome.Missing);

            var note = await ReadValueAsync<Note>(conn, tx, NoteKey(noteId), ct).ConfigureAwait(false);
            if (note is null)
            {
                // The row went away underneath the mark. Clearing it keeps the ledger from pointing at
                // something no restore could ever produce.
                held.Remove(noteId);
                await WriteValueAsync(conn, tx, NoteTrashKey, held, ct).ConfigureAwait(false);
                return new TrashRestore(TrashRestoreOutcome.Missing);
            }

            var placement = await ResolvePlacementAsync(conn, tx, note.FolderId, ct).ConfigureAwait(false);
            if (placement.Outcome == TrashRestoreOutcome.BlockedByContainer)
                return new TrashRestore(TrashRestoreOutcome.BlockedByContainer);

            if (placement.Outcome == TrashRestoreOutcome.Rooted)
            {
                note.FolderId = null;
                await WriteValueAsync(conn, tx, NoteKey(noteId), note, ct).ConfigureAwait(false);
                rewritten = noteId;
            }

            held.Remove(noteId);
            await WriteValueAsync(conn, tx, NoteTrashKey, held, ct).ConfigureAwait(false);

            return placement.Outcome == TrashRestoreOutcome.Rooted
                ? new TrashRestore(TrashRestoreOutcome.Rooted)
                : new TrashRestore(TrashRestoreOutcome.Restored, placement.FolderId, placement.FolderName);
        }, cancellationToken).ConfigureAwait(false);

        if (rewritten is not null)
            NotesChanged?.Invoke(rewritten);

        return restore;
    }

    public Task PurgeNoteAsync(string entryId, CancellationToken cancellationToken = default) =>
        WriteAsync(async (conn, tx, ct) =>
        {
            await PurgeNotesAsync(conn, tx, entryId, ct).ConfigureAwait(false);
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
            await ClearMarksAsync(conn, tx, NoteTrashKey, entryIds, ct).ConfigureAwait(false);
            return true;
        }, cancellationToken);

    // ---- Folder capture, driven by the library's trash source on its own transaction --------------

    /// <summary>How many live notes are filed in any of the folders.</summary>
    internal static async Task<int> CountLiveNotesInAsync(
        SqliteConnection conn, SqliteTransaction? tx, IReadOnlySet<string> folderIds, CancellationToken ct)
    {
        if (!await HasNotesAsync(conn, tx, ct).ConfigureAwait(false))
            return 0;

        var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
        var count = 0;
        foreach (var noteId in await ListNoteIdsAsync(conn, tx, ct).ConfigureAwait(false))
        {
            if (held.ContainsKey(noteId))
                continue;

            var note = await ReadValueAsync<Note>(conn, tx, NoteKey(noteId), ct).ConfigureAwait(false);
            if (note?.FolderId is not null && folderIds.Contains(note.FolderId))
                count++;
        }

        return count;
    }

    /// <summary>
    /// Marks every live note filed in one of the folders as held by the entry, and returns how many the
    /// entry holds afterwards. A note another entry holds is left alone.
    /// </summary>
    internal static async Task<int> HoldNotesInAsync(
        SqliteConnection conn, SqliteTransaction tx, IReadOnlySet<string> folderIds, string entryId, CancellationToken ct)
    {
        if (!await HasNotesAsync(conn, tx, ct).ConfigureAwait(false))
            return 0;

        var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
        foreach (var noteId in await ListNoteIdsAsync(conn, tx, ct).ConfigureAwait(false))
        {
            if (held.ContainsKey(noteId))
                continue;

            var note = await ReadValueAsync<Note>(conn, tx, NoteKey(noteId), ct).ConfigureAwait(false);
            if (note?.FolderId is not null && folderIds.Contains(note.FolderId))
                held[noteId] = entryId;
        }

        await WriteValueAsync(conn, tx, NoteTrashKey, held, ct).ConfigureAwait(false);
        return held.Values.Count(owner => owner == entryId);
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

    /// <summary>Destroys the notes the entry holds, with their index entries and commit marks.</summary>
    internal static async Task PurgeNotesAsync(
        SqliteConnection conn, SqliteTransaction tx, string entryId, CancellationToken ct)
    {
        if (!await HasNotesAsync(conn, tx, ct).ConfigureAwait(false))
            return;

        var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
        var noteIds = held.Where(pair => pair.Value == entryId).Select(pair => pair.Key).ToList();
        if (noteIds.Count == 0)
            return;

        await DestroyNoteRowsAsync(conn, tx, noteIds, ct).ConfigureAwait(false);
        foreach (var noteId in noteIds)
            held.Remove(noteId);
        await WriteValueAsync(conn, tx, NoteTrashKey, held, ct).ConfigureAwait(false);
    }

    // ---- Shared ----------------------------------------------------------------------------------

    /// <summary>Whether the key and value table exists, which it does not on a database no note was ever written to.</summary>
    private static Task<bool> HasNotesAsync(SqliteConnection conn, SqliteTransaction? tx, CancellationToken ct) =>
        SqliteCommands.TableExistsAsync(conn, tx, "Storage", ct);

    /// <summary>Where an item filed in <paramref name="folderId"/> would come back to.</summary>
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
        var note = await ReadValueAsync<Note>(conn, tx, NoteKey(noteId), ct).ConfigureAwait(false);
        if (note is null)
            return null;

        var origin = await FolderNameAsync(conn, tx, note.FolderId, ct).ConfigureAwait(false);
        return new TrashSnapshot(note.Title, origin, 0);
    }

    /// <summary>The name of a live folder, or null when it is missing or itself held.</summary>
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

        if (changed)
            await WriteValueAsync(conn, tx, IndexKey, index, ct).ConfigureAwait(false);
    }

    private static async Task ClearMarksAsync(
        SqliteConnection conn, SqliteTransaction tx, string key, IReadOnlyCollection<string> entryIds, CancellationToken ct)
    {
        if (entryIds.Count == 0)
            return;

        var map = await ReadMapAsync(conn, tx, key, ct).ConfigureAwait(false);
        var wanted = entryIds.ToHashSet(StringComparer.Ordinal);
        var removed = map.Where(pair => wanted.Contains(pair.Value)).Select(pair => pair.Key).ToList();
        if (removed.Count == 0)
            return;

        foreach (var id in removed)
            map.Remove(id);
        await WriteValueAsync(conn, tx, key, map, ct).ConfigureAwait(false);
    }

    private static async Task<Dictionary<string, string>> ReadMapAsync(
        SqliteConnection conn, SqliteTransaction? tx, string key, CancellationToken ct) =>
        await ReadValueAsync<Dictionary<string, string>>(conn, tx, key, ct).ConfigureAwait(false) ?? [];

    /// <summary>The entry ids that hold at least one folder.</summary>
    private async Task<HashSet<string>> ReadFolderEntryIdsAsync(CancellationToken cancellationToken)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var entries = new HashSet<string>(StringComparer.Ordinal);
        await using var connection = new SqliteConnection(_connectionString);
        await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT DISTINCT TrashId FROM LibraryFolders WHERE TrashId IS NOT NULL;";
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            entries.Add(reader.GetString(0));
        return entries;
    }

    /// <summary>
    /// Reads one trash map off a short-lived connection rather than the writer, so the read paths that
    /// consult it on every listing do not queue behind whatever is being written.
    /// </summary>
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
            // Unreadable here would mean silently showing deleted items again, so it fails loudly.
            throw new InvalidOperationException($"The trash map '{key}' could not be read.", ex);
        }
    }

    /// <summary>Whether the trash is holding a note, for the write paths that must refuse one.</summary>
    private static async Task<bool> IsNoteHeldAsync(
        SqliteConnection conn, SqliteTransaction tx, string noteId, CancellationToken ct)
    {
        var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
        return held.ContainsKey(noteId);
    }
}
