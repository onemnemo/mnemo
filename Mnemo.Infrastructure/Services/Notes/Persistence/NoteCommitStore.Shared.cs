using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>
/// The seam other stores write through when a change has to land in the same transaction as notes.
/// </summary>
public sealed partial class NoteCommitStore
{
    /// <summary>
    /// Runs <paramref name="write"/> inside this store's write gate and one transaction: everything it
    /// writes commits together or not at all. The callback must never call a public method of this
    /// store, because the gate is not re-entrant and the call would wait on itself.
    /// <para>
    /// Sync hints and the library change notice go out after the commit. Nothing goes out when the
    /// callback throws or is cancelled.
    /// </para>
    /// </summary>
    internal async Task<T> WriteSharedAsync<T>(Func<SharedWrite, Task<T>> write, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(write);

        SharedWrite? shared = null;
        var result = await WriteAsync(async (conn, tx, ct) =>
        {
            shared = new SharedWrite(this, conn, tx, ct);
            return await write(shared).ConfigureAwait(false);
        }, cancellationToken).ConfigureAwait(false);

        if (shared is { CreatedCount: > 0 } or { PlacedCount: > 0 })
            Raise(NoteChangeKind.Library, null, 0);
        if (shared is not null)
        {
            foreach (var (noteId, ver) in shared.Renamed)
            {
                NotesChanged?.Invoke(noteId);
                Raise(NoteChangeKind.Metadata, noteId, ver);
            }
        }

        return result;
    }

    /// <summary>
    /// Runs <paramref name="read"/> on a short-lived connection, so a read never queues behind the
    /// writer. It sees committed data only.
    /// </summary>
    internal async Task<T> ReadSharedAsync<T>(Func<SqliteConnection, CancellationToken, Task<T>> read, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(read);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await using var connection = await OpenReaderAsync(cancellationToken).ConfigureAwait(false);
        return await read(connection, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>The writer's connection and transaction for one <see cref="WriteSharedAsync{T}"/> call.</summary>
    internal sealed class SharedWrite
    {
        private readonly NoteCommitStore _store;

        internal SharedWrite(NoteCommitStore store, SqliteConnection connection, SqliteTransaction transaction, CancellationToken cancellationToken)
        {
            _store = store;
            Connection = connection;
            Transaction = transaction;
            CancellationToken = cancellationToken;
        }

        public SqliteConnection Connection { get; }

        public SqliteTransaction Transaction { get; }

        public CancellationToken CancellationToken { get; }

        internal int CreatedCount { get; private set; }

        /// <summary>How many notes <see cref="PlaceNotesAsync"/> moved, so the library change goes out after the commit.</summary>
        internal int PlacedCount { get; private set; }

        /// <summary>The notes <see cref="RenameNotesAsync"/> retitled, with their versions, announced after the commit.</summary>
        internal List<(string NoteId, long Ver)> Renamed { get; } = [];

        /// <summary>The stored note with its blocks, or null when there is none. A held note is returned too.</summary>
        public async Task<Note?> GetNoteAsync(string noteId)
        {
            var stored = await ReadStoredAsync(Connection, Transaction, noteId, CancellationToken).ConfigureAwait(false);
            if (stored is null)
                return null;
            await FillBlocksAsync(Connection, Transaction, noteId, stored, CancellationToken).ConfigureAwait(false);
            return stored.Note;
        }

        /// <summary>The stored note for what is beside its body. The blocks of a note with block rows are not read. A held note is returned too.</summary>
        public async Task<Note?> GetHeadAsync(string noteId) =>
            (await ReadStoredAsync(Connection, Transaction, noteId, CancellationToken).ConfigureAwait(false))?.Note;

        /// <summary>Whether the trash is holding the note.</summary>
        public Task<bool> IsNoteHeldAsync(string noteId) =>
            NoteCommitStore.IsNoteHeldAsync(Connection, Transaction, noteId, CancellationToken);

        /// <summary>
        /// Creates every note, or none. Refuses, with nothing written, when a note id is blank, repeated
        /// in the batch, already stored, or held by the trash.
        /// <para>
        /// Each note gets version 1, its creation time (kept when the caller set one) and a note sid
        /// that is well formed and not used by any stored note or by the rest of the batch. Block sids
        /// are repaired as a save would. The note index is read and written once.
        /// </para>
        /// <para>
        /// Progress reports the number of notes written so far. Cancellation is checked before each
        /// note and throws, which rolls the whole transaction back.
        /// </para>
        /// <para>
        /// The passed <see cref="Note"/> objects are changed (sid, version, times) even when the call is
        /// refused or rolled back, so a caller must not reuse them as if nothing happened.
        /// </para>
        /// </summary>
        public async Task<Result> CreateNotesAsync(IReadOnlyList<Note> notes, IProgress<int>? progress = null)
        {
            ArgumentNullException.ThrowIfNull(notes);
            if (notes.Count == 0)
                return Result.Success();

            var ct = CancellationToken;
            var batchIds = new HashSet<string>(notes.Count, StringComparer.Ordinal);
            foreach (var note in notes)
            {
                if (string.IsNullOrWhiteSpace(note.NoteId) || !batchIds.Add(note.NoteId))
                    return Result.Failure("A note id is blank or appears more than once.");
            }

            var held = await ReadMapAsync(Connection, Transaction, NoteTrashKey, ct).ConfigureAwait(false);
            foreach (var noteId in batchIds)
            {
                if (held.ContainsKey(noteId))
                    return Result.Failure($"Note {noteId} is held by the trash.");
            }

            if (await FirstStoredAsync(batchIds, ct).ConfigureAwait(false) is { } stored)
                return Result.Failure($"Note {stored} already exists.");

            var taken = await ReadNoteSidsAsync(Connection, Transaction, string.Empty, ct).ConfigureAwait(false);
            var now = DateTime.UtcNow;

            await using var insert = Connection.CreateCommand();
            insert.Transaction = Transaction;
            insert.CommandText = "INSERT INTO Storage (Key, Value) VALUES ($key, $value) ON CONFLICT(Key) DO UPDATE SET Value = excluded.Value";
            var key = insert.Parameters.Add("$key", SqliteType.Text);
            var value = insert.Parameters.Add("$value", SqliteType.Text);

            var written = 0;
            foreach (var note in notes)
            {
                ct.ThrowIfCancellationRequested();

                if (!Sid.IsWellFormedNoteSid(note.Sid) || !taken.Add(note.Sid))
                {
                    note.Sid = _store._sids.NextNoteSid(taken);
                    taken.Add(note.Sid);
                }

                BlockSids.Repair(note.Blocks, _store._sids);
                note.Ver = 1;
                note.ModifiedAt = now;
                if (note.CreatedAt == default)
                    note.CreatedAt = now;

                key.Value = NoteKey(note.NoteId);
                value.Value = JsonSerializer.Serialize(note);
                await insert.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
                await _store.NotifyNoteWrittenAsync(Connection, Transaction, note, ct).ConfigureAwait(false);

                _store.HintNote(note.NoteId);
                progress?.Report(++written);
            }

            ct.ThrowIfCancellationRequested();

            var index = await ReadValueAsync<List<string>>(Connection, Transaction, IndexKey, ct).ConfigureAwait(false) ?? new List<string>();
            var indexed = new HashSet<string>(index, StringComparer.Ordinal);
            foreach (var note in notes)
            {
                if (indexed.Add(note.NoteId))
                    index.Add(note.NoteId);
            }

            await WriteValueAsync(Connection, Transaction, IndexKey, index, ct).ConfigureAwait(false);

            CreatedCount += notes.Count;
            return Result.Success();
        }

        /// <summary>
        /// Gives each stored, not held note its new title, as a rename does: the note row, the participant's
        /// projection and the sync hint. Each retitled note is announced as a metadata
        /// change after the commit. A note that is missing or held is skipped, and so is one that already
        /// has the title. Returns the ids it retitled.
        /// </summary>
        public async Task<IReadOnlyList<string>> RenameNotesAsync(IReadOnlyList<(string NoteId, string Title)> renames)
        {
            ArgumentNullException.ThrowIfNull(renames);
            var done = new List<string>();
            if (renames.Count == 0)
                return done;

            var ct = CancellationToken;
            var held = await ReadMapAsync(Connection, Transaction, NoteTrashKey, ct).ConfigureAwait(false);
            var now = DateTime.UtcNow;
            foreach (var (noteId, title) in renames)
            {
                ct.ThrowIfCancellationRequested();
                if (held.ContainsKey(noteId))
                    continue;
                // The note keeps the format it has, so its blocks are not read.
                if (await ReadStoredAsync(Connection, Transaction, noteId, ct).ConfigureAwait(false) is not { } stored)
                    continue;
                if (stored.Note.Title == title)
                    continue;

                stored.Note.Title = title;
                stored.Note.ModifiedAt = now;
                await WriteStoredAsync(Connection, Transaction, noteId, stored, ct).ConfigureAwait(false);
                await _store.NotifyNoteWrittenAsync(Connection, Transaction, stored, null, ct).ConfigureAwait(false);
                _store.HintNote(noteId);
                Renamed.Add((noteId, stored.Note.Ver));
                done.Add(noteId);
            }

            return done;
        }

        /// <summary>The ids of every note the trash holds, read once for a loop over many notes.</summary>
        public async Task<IReadOnlySet<string>> ReadHeldNoteIdsAsync()
        {
            var held = await ReadMapAsync(Connection, Transaction, NoteTrashKey, CancellationToken).ConfigureAwait(false);
            return held.Keys.ToHashSet(StringComparer.Ordinal);
        }

        /// <summary>
        /// Puts each stored note under its parent note and in its folder. Its edit time and version stay, because the
        /// note itself did not change. A note that is missing, or already there, is skipped. Returns the ids it moved.
        /// </summary>
        public async Task<IReadOnlyList<string>> PlaceNotesAsync(IReadOnlyList<(string NoteId, string? ParentNoteId, string? FolderId)> places)
        {
            ArgumentNullException.ThrowIfNull(places);
            var done = new List<string>();
            var ct = CancellationToken;
            foreach (var (noteId, parentId, folderId) in places)
            {
                ct.ThrowIfCancellationRequested();
                if (await ReadStoredAsync(Connection, Transaction, noteId, ct).ConfigureAwait(false) is not { } stored)
                    continue;
                if (stored.Note.ParentNoteId == parentId && stored.Note.FolderId == folderId)
                    continue;

                stored.Note.ParentNoteId = parentId;
                stored.Note.FolderId = folderId;
                await WriteStoredAsync(Connection, Transaction, noteId, stored, ct).ConfigureAwait(false);
                await _store.NotifyNoteWrittenAsync(Connection, Transaction, stored, null, ct).ConfigureAwait(false);
                _store.HintNote(noteId);
                done.Add(noteId);
            }

            PlacedCount += done.Count;
            return done;
        }

        /// <summary>One of the ids a note row already exists for, or null when none does.</summary>
        private async Task<string?> FirstStoredAsync(HashSet<string> noteIds, CancellationToken ct)
        {
            await using var cmd = Connection.CreateCommand();
            cmd.Transaction = Transaction;
            cmd.CommandText = "SELECT Key FROM Storage WHERE Key IN (SELECT value FROM json_each($keys)) LIMIT 1";
            var keys = new List<string>(noteIds.Count);
            foreach (var noteId in noteIds)
                keys.Add(NoteKey(noteId));
            cmd.Parameters.AddWithValue("$keys", JsonSerializer.Serialize(keys));

            var found = await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false) as string;
            return found?["note_".Length..];
        }
    }
}
