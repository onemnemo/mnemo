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

        await using var connection = await OpenReaderAsync(cancellationToken).ConfigureAwait(false);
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

    public async Task<TrashSnapshot?> CaptureNoteAsync(string noteId, string entryId, bool withSubPages = true, CancellationToken cancellationToken = default)
    {
        var captured = await WriteAsync(async (conn, tx, ct) =>
        {
            var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);

            // A repeat capture by the same entry gives the same answer so a retried delete takes effect once.
            if (held.TryGetValue(noteId, out var owner) && owner != entryId)
                return null;

            var snapshot = await NoteSnapshotAsync(conn, tx, noteId, ct).ConfigureAwait(false);
            if (snapshot is null)
                return null;

            var subPages = withSubPages ? await LiveSubPagesAsync(conn, tx, noteId, entryId, held, ct).ConfigureAwait(false) : [];
            List<string> taken = [noteId, .. subPages];
            foreach (var id in taken)
                held[id] = entryId;
            await WriteValueAsync(conn, tx, NoteTrashKey, held, ct).ConfigureAwait(false);
            if (_participant is { } participant)
                await participant.OnNotesHeldAsync(conn, tx, taken, ct).ConfigureAwait(false);
            foreach (var id in taken)
                HintNote(id);
            return snapshot with { ContainedCount = subPages.Count };
        }, snapshot => snapshot is null ? null : (NoteChangeKind.Deleted, noteId, 0), cancellationToken).ConfigureAwait(false);

        if (captured is { ContainedCount: > 0 })
            Raise(NoteChangeKind.Library, null, 0);
        return captured;
    }

    public async Task<TrashRestore> RestoreNoteAsync(string entryId, CancellationToken cancellationToken = default)
    {
        var rewritten = new List<string>();
        var restore = await WriteAsync(async (conn, tx, ct) =>
        {
            var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
            var notes = new Dictionary<string, StoredNote>(StringComparer.Ordinal);
            var marked = held.Where(pair => pair.Value == entryId).Select(pair => pair.Key).ToList();
            foreach (var noteId in marked)
            {
                if (await ReadStoredAsync(conn, tx, noteId, ct).ConfigureAwait(false) is { } stored)
                    notes.Add(noteId, stored);
                else
                    // Clears the mark so the ledger never points at a row that is gone.
                    held.Remove(noteId);
            }

            if (notes.Count == 0)
            {
                if (marked.Count > 0)
                    await WriteValueAsync(conn, tx, NoteTrashKey, held, ct).ConfigureAwait(false);
                return new TrashRestore(TrashRestoreOutcome.Missing);
            }

            var rooted = new List<string>();
            var restored = new TrashRestore(TrashRestoreOutcome.Restored);
            // The page that was deleted says where the entry went. Its sub-pages have their parent in the entry.
            var top = notes.Keys.FirstOrDefault(id => notes[id].Note.ParentNoteId is not { } parent || !notes.ContainsKey(parent)) ?? notes.Keys.First();
            foreach (var (noteId, stored) in notes)
            {
                var placement = await ResolvePlacementAsync(conn, tx, stored.Note.FolderId, ct).ConfigureAwait(false);
                if (placement.Outcome == TrashRestoreOutcome.BlockedByContainer)
                    return new TrashRestore(TrashRestoreOutcome.BlockedByContainer);
                if (placement.Outcome == TrashRestoreOutcome.Rooted)
                    rooted.Add(noteId);
                if (noteId == top)
                    restored = new TrashRestore(placement.Outcome, placement.FolderId, placement.FolderName);
            }

            foreach (var noteId in rooted)
            {
                var stored = notes[noteId];
                stored.Note.FolderId = null;
                await WriteStoredAsync(conn, tx, noteId, stored, ct).ConfigureAwait(false);
                await NotifyNoteWrittenAsync(conn, tx, stored, true, ct).ConfigureAwait(false);
                rewritten.Add(noteId);
            }

            foreach (var noteId in notes.Keys)
                held.Remove(noteId);
            await WriteValueAsync(conn, tx, NoteTrashKey, held, ct).ConfigureAwait(false);
            if (_participant is { } participant)
                await participant.OnNotesReleasedAsync(conn, tx, notes.Keys, ct).ConfigureAwait(false);
            foreach (var noteId in notes.Keys)
                HintNote(noteId);

            return restored;
        }, cancellationToken).ConfigureAwait(false);

        foreach (var noteId in rewritten)
            NotesChanged?.Invoke(noteId);

        if (Returned(restore))
            Raise(NoteChangeKind.Library, null, 0);

        return restore;
    }

    public async Task<string?> FindNoteEntryAsync(string noteId, CancellationToken cancellationToken = default)
    {
        var held = await ReadMapAsync(NoteTrashKey, cancellationToken).ConfigureAwait(false);
        if (!held.TryGetValue(noteId, out var entryId))
            return null;
        return (await ReadFolderEntryIdsAsync(cancellationToken).ConfigureAwait(false)).Contains(entryId) ? null : entryId;
    }

    public async Task<bool> ReleaseNoteAsync(string noteId, CancellationToken cancellationToken = default)
    {
        if (await FindNoteEntryAsync(noteId, cancellationToken).ConfigureAwait(false) is not { } entryId)
            return false;

        var released = await WriteAsync(async (conn, tx, ct) =>
        {
            var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
            // The last note of an entry is brought back by restoring the entry, so none is left empty.
            if (!held.TryGetValue(noteId, out var owner) || owner != entryId || held.Values.Count(id => id == entryId) < 2)
                return false;

            held.Remove(noteId);
            await WriteValueAsync(conn, tx, NoteTrashKey, held, ct).ConfigureAwait(false);
            if (_participant is { } participant)
                await participant.OnNotesReleasedAsync(conn, tx, [noteId], ct).ConfigureAwait(false);
            HintNote(noteId);
            return true;
        }, cancellationToken).ConfigureAwait(false);

        if (released)
            Raise(NoteChangeKind.Library, null, 0);
        return released;
    }

    public async Task PurgeNoteAsync(string entryId, CancellationToken cancellationToken = default)
    {
        NoteDestruction? destruction = null;
        await WriteAsync(async (conn, tx, ct) =>
        {
            destruction = await PurgeNotesAsync(conn, tx, _participant, entryId, ct).ConfigureAwait(false);
            foreach (var noteId in destruction.Destroyed)
                HintNote(noteId);
            return true;
        }, cancellationToken).ConfigureAwait(false);

        AnnouncePurge(destruction);
    }

    /// <summary>
    /// Run after the commit of a purge that went through <see cref="PurgeNotesAsync"/> on another
    /// store's transaction. When the purge took notes nobody asked for by id, the text index hears about
    /// them and the library is told to refresh.
    /// </summary>
    internal void AnnouncePurge(NoteDestruction? destruction)
    {
        if (destruction is not { Expanded: true })
            return;

        AnnounceExpandedDestruction(destruction);
        Raise(NoteChangeKind.Library, null, 0);
    }

    /// <summary>Tells the text index about the notes a purge took that nobody asked for by id.</summary>
    private void AnnounceExpandedDestruction(NoteDestruction destruction)
    {
        foreach (var noteId in destruction.Destroyed.Skip(destruction.Requested))
            NotesChanged?.Invoke(noteId);
    }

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
            foreach (var noteId in await LetGoAsync(conn, tx, _participant, entryIds, ct).ConfigureAwait(false))
                HintNote(noteId);
            return true;
        }, cancellationToken);

    internal static async Task<int> CountLiveNotesInAsync(
        SqliteConnection conn, SqliteTransaction? tx, INoteWriteParticipant? participant, IReadOnlySet<string> folderIds, CancellationToken ct)
    {
        if (!await HasNotesAsync(conn, tx, ct).ConfigureAwait(false))
            return 0;

        var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
        return (await LiveNotesFiledInAsync(conn, tx, participant, folderIds, held, ct).ConfigureAwait(false)).Count;
    }

    /// <summary>A note another entry holds is left alone.</summary>
    internal static async Task<int> HoldNotesInAsync(
        SqliteConnection conn, SqliteTransaction tx, INoteWriteParticipant? participant, IReadOnlySet<string> folderIds, string entryId, CancellationToken ct)
    {
        if (!await HasNotesAsync(conn, tx, ct).ConfigureAwait(false))
            return 0;

        var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
        var taken = await LiveNotesFiledInAsync(conn, tx, participant, folderIds, held, ct).ConfigureAwait(false);
        foreach (var noteId in taken)
            held[noteId] = entryId;

        await WriteValueAsync(conn, tx, NoteTrashKey, held, ct).ConfigureAwait(false);
        if (participant is not null)
            await participant.OnNotesHeldAsync(conn, tx, taken, ct).ConfigureAwait(false);
        return held.Values.Count(owner => owner == entryId);
    }

    /// <summary>
    /// The ids of the notes no entry holds that are filed in one of the folders. A row note of a database
    /// is never among them: it hides with its database and is destroyed with it.
    /// </summary>
    private static async Task<List<string>> LiveNotesFiledInAsync(
        SqliteConnection conn,
        SqliteTransaction? tx,
        INoteWriteParticipant? participant,
        IReadOnlySet<string> folderIds,
        IReadOnlyDictionary<string, string> held,
        CancellationToken ct)
    {
        await RequireParticipantWhenRecordsExistAsync(conn, tx, participant, ct).ConfigureAwait(false);

        var filed = new List<string>();
        foreach (var noteId in await ListNoteIdsAsync(conn, tx, ct).ConfigureAwait(false))
        {
            if (held.ContainsKey(noteId))
                continue;

            var note = (await ReadStoredAsync(conn, tx, noteId, ct).ConfigureAwait(false))?.Note;
            if (note?.FolderId is not null && folderIds.Contains(note.FolderId))
                filed.Add(noteId);
        }

        if (participant is null || filed.Count == 0)
            return filed;

        var owned = await participant.FindOwnedNotesAsync(conn, tx, filed, ct).ConfigureAwait(false);
        if (owned.Count > 0)
            filed.RemoveAll(owned.Contains);
        return filed;
    }

    /// <summary>
    /// The pages shown under a page in the library, at any depth, that no other entry holds. A sub-page in another
    /// folder is shown there on its own, so it is left alone. The rows of a database are left out with everything
    /// under them, because they follow their database and it can move to another page.
    /// </summary>
    private async Task<List<string>> LiveSubPagesAsync(
        SqliteConnection conn,
        SqliteTransaction tx,
        string noteId,
        string entryId,
        IReadOnlyDictionary<string, string> held,
        CancellationToken ct)
    {
        await RequireParticipantWhenRecordsExistAsync(conn, tx, _participant, ct).ConfigureAwait(false);
        await RefreshSlotsAsync(conn, tx, ct).ConfigureAwait(false);

        var found = new List<string>();
        var seen = new HashSet<string>(StringComparer.Ordinal) { noteId };
        HashSet<string>? folders = null;
        List<string> level = [noteId];
        while (level.Count > 0)
        {
            var parents = level.ToHashSet(StringComparer.Ordinal);
            var next = new List<string>();
            foreach (var (id, slot) in _slots)
            {
                if (slot.ParentNoteId is not { } parent || !parents.Contains(parent) || !seen.Add(id))
                    continue;
                if (held.TryGetValue(id, out var owner) && owner != entryId)
                    continue;

                var parentFolder = _slots.GetValueOrDefault(parent).FolderId;
                if (slot.FolderId != parentFolder)
                {
                    // The library draws a note at the root when its folder is gone.
                    folders ??= await ReadFolderIdsAsync(conn, tx, ct).ConfigureAwait(false);
                    if (folders.Contains(slot.FolderId ?? string.Empty) || folders.Contains(parentFolder ?? string.Empty))
                        continue;
                }

                next.Add(id);
            }

            if (_participant is { } participant && next.Count > 0)
            {
                var rows = await participant.FindOwnedNotesAsync(conn, tx, next, ct).ConfigureAwait(false);
                next.RemoveAll(rows.Contains);
            }

            found.AddRange(next);
            level = next;
        }

        return found;
    }

    private static async Task<HashSet<string>> ReadFolderIdsAsync(SqliteConnection conn, SqliteTransaction tx, CancellationToken ct)
    {
        var ids = new HashSet<string>(StringComparer.Ordinal);
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT Id FROM LibraryFolders;";
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
            ids.Add(reader.GetString(0));
        return ids;
    }

    internal static async Task ReleaseNotesAsync(
        SqliteConnection conn, SqliteTransaction tx, INoteWriteParticipant? participant, IReadOnlyCollection<string> entryIds, CancellationToken ct)
    {
        if (await HasNotesAsync(conn, tx, ct).ConfigureAwait(false))
            await LetGoAsync(conn, tx, participant, entryIds, ct).ConfigureAwait(false);
    }

    /// <summary>Lets go of every note the entries hold and answers which notes those were.</summary>
    private static async Task<List<string>> LetGoAsync(
        SqliteConnection conn, SqliteTransaction tx, INoteWriteParticipant? participant, IReadOnlyCollection<string> entryIds, CancellationToken ct)
    {
        var released = await ClearMarksAsync(conn, tx, NoteTrashKey, entryIds, ct).ConfigureAwait(false);
        if (participant is not null && released.Count > 0)
            await participant.OnNotesReleasedAsync(conn, tx, released, ct).ConfigureAwait(false);
        return released;
    }

    /// <summary>
    /// Destroys the notes the entry holds, with their index entries and commit marks, and everything the
    /// participant adds to the set. Answers which notes were destroyed.
    /// </summary>
    internal static async Task<NoteDestruction> PurgeNotesAsync(
        SqliteConnection conn, SqliteTransaction tx, INoteWriteParticipant? participant, string entryId, CancellationToken ct)
    {
        if (!await HasNotesAsync(conn, tx, ct).ConfigureAwait(false))
            return new NoteDestruction([], [], 0);

        var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
        var noteIds = held.Where(pair => pair.Value == entryId).Select(pair => pair.Key).ToList();
        if (noteIds.Count == 0)
            return new NoteDestruction([], [], 0);

        return await DestroyNoteRowsAsync(conn, tx, participant, noteIds, entryId, ct).ConfigureAwait(false);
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

    /// <summary>
    /// The one place a note row is destroyed. The participant widens the set first, then the whole set goes
    /// with one index rewrite, one held-map rewrite and batched key deletes. There is no savepoint here: a
    /// failure rolls the whole purge back, so the trash entry is retried later.
    /// </summary>
    internal static async Task<NoteDestruction> DestroyNoteRowsAsync(
        SqliteConnection conn,
        SqliteTransaction tx,
        INoteWriteParticipant? participant,
        IReadOnlyCollection<string> noteIds,
        string? purgingEntryId,
        CancellationToken ct)
    {
        await RequireParticipantWhenRecordsExistAsync(conn, tx, participant, ct).ConfigureAwait(false);

        IReadOnlyList<string> destroy = noteIds.Distinct(StringComparer.Ordinal).ToList();
        IReadOnlyList<string> detached = [];
        IReadOnlyList<string> databases = [];
        if (participant is not null)
        {
            var expansion = await participant.ExpandDestroySetAsync(conn, tx, noteIds, purgingEntryId, ct).ConfigureAwait(false);
            destroy = expansion.Destroy;
            detached = expansion.Detached;
            databases = expansion.Databases;
        }

        var doomed = destroy.ToHashSet(StringComparer.Ordinal);
        var index = await ReadValueAsync<List<string>>(conn, tx, IndexKey, ct).ConfigureAwait(false) ?? [];
        var indexChanged = index.RemoveAll(doomed.Contains) > 0;

        await DeleteKeysAsync(conn, tx, destroy.Select(NoteKey).Concat(destroy.Select(CommitKey)).ToList(), ct).ConfigureAwait(false);
        await DeleteBlockRowsAsync(conn, tx, destroy, ct).ConfigureAwait(false);
        await DeleteHeightsAsync(conn, tx, destroy, ct).ConfigureAwait(false);
        if (indexChanged)
            await WriteValueAsync(conn, tx, IndexKey, index, ct).ConfigureAwait(false);

        var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
        if (held.Keys.Any(doomed.Contains))
        {
            foreach (var noteId in doomed)
                held.Remove(noteId);
            await WriteValueAsync(conn, tx, NoteTrashKey, held, ct).ConfigureAwait(false);
        }

        if (participant is not null)
            await participant.OnNotesDestroyedAsync(conn, tx, destroy, detached, databases, ct).ConfigureAwait(false);

        return new NoteDestruction(destroy, detached, noteIds.Count);
    }

    /// <summary>Lets go of every item the entries hold, and answers which items those were.</summary>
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

        await using var connection = await OpenReaderAsync(cancellationToken).ConfigureAwait(false);
        return await LibraryFolderSql.HeldFolderEntryIdsAsync(connection, null, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Reads off the writer so listings do not queue behind writes.</summary>
    private async Task<IReadOnlyDictionary<string, string>> ReadMapAsync(string key, CancellationToken cancellationToken)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await using var connection = await OpenReaderAsync(cancellationToken).ConfigureAwait(false);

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
