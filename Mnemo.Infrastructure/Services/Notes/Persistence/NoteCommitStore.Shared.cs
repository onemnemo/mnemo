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
    /// Runs <paramref name="write"/> inside the write gate of this store and one transaction. Sync hints and the
    /// change notice go out after the commit. The callback must never call a public method of this store because that
    /// call would wait forever for the gate.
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

        if (shared is { CreatedCount: > 0 } or { PlacedCount: > 0 } or { Destroyed.Count: > 0 })
            Raise(NoteChangeKind.Library, null, 0);
        if (shared is not null)
        {
            foreach (var noteId in shared.Destroyed)
                NotesChanged?.Invoke(noteId);
            foreach (var (noteId, ver) in shared.Renamed)
            {
                NotesChanged?.Invoke(noteId);
                Raise(NoteChangeKind.Metadata, noteId, ver);
            }
        }

        return result;
    }

    /// <summary>
    /// Runs <paramref name="read"/> on its own connection so a read never waits for the writer. It sees committed
    /// data only.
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

        /// <summary>
        /// The number of notes <see cref="PlaceNotesAsync"/> moved. The library change goes out after the commit.
        /// </summary>
        internal int PlacedCount { get; private set; }

        /// <summary>
        /// The notes <see cref="RenameNotesAsync"/> renamed with their versions. They are announced after the commit.
        /// </summary>
        internal List<(string NoteId, long Ver)> Renamed { get; } = [];

        /// <summary>
        /// The notes <see cref="DestroyNotesAsync"/> destroyed. They are announced after the commit.
        /// </summary>
        internal List<string> Destroyed { get; } = [];

        /// <summary>The stored note with its blocks. Null when there is none. A held note is returned too.</summary>
        public Task<Note?> GetNoteAsync(string noteId) => ReadNoteAsync(Connection, Transaction, noteId, CancellationToken);

        /// <summary>
        /// The stored note without its body. The blocks of a note with block rows are not read. A held note is
        /// returned too.
        /// </summary>
        public async Task<Note?> GetHeadAsync(string noteId) =>
            (await ReadStoredAsync(Connection, Transaction, noteId, CancellationToken).ConfigureAwait(false))?.Note;

        /// <summary>Whether the trash is holding the note.</summary>
        public Task<bool> IsNoteHeldAsync(string noteId) =>
            NoteCommitStore.IsNoteHeldAsync(Connection, Transaction, noteId, CancellationToken);

        /// <summary>
        /// Creates every note or none. Writes nothing and fails when a note id is blank, used twice, already stored
        /// or held by the trash.
        /// </summary>
        /// <remarks>
        /// The passed notes get a sid, a version and times even when the call fails or is rolled back. A caller must
        /// not use them again in that case.
        /// </remarks>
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

            var taken = await _store.ReadNoteSidsAsync(Connection, Transaction, string.Empty, ct).ConfigureAwait(false);
            var now = DateTime.UtcNow;

            // Written as one value and not as block rows. The blocks move to rows the next time the body is saved.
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
                _store.SetSlot(note.NoteId, note);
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
        /// Renames each stored note as a normal rename does. Notes that are missing, held or already have the title
        /// are skipped. Each renamed note is announced after the commit. Returns the ids it renamed.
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
                // The note keeps its format so its blocks are not read.
                if (await ReadStoredAsync(Connection, Transaction, noteId, ct).ConfigureAwait(false) is not { } stored)
                    continue;
                if (stored.Note.Title == title)
                    continue;

                stored.Note.Title = title;
                stored.Note.ModifiedAt = now;
                await _store.WriteStoredAsync(Connection, Transaction, noteId, stored, ct).ConfigureAwait(false);
                await _store.NotifyNoteWrittenAsync(Connection, Transaction, stored, true, ct).ConfigureAwait(false);
                _store.HintNote(noteId);
                Renamed.Add((noteId, stored.Note.Ver));
                done.Add(noteId);
            }

            return done;
        }

        /// <summary>
        /// Destroys the notes with everything that belongs to them like a hard delete. It does not check whether the
        /// trash holds them.
        /// </summary>
        public async Task DestroyNotesAsync(IReadOnlyCollection<string> noteIds)
        {
            var destruction = await DestroyNoteRowsAsync(Connection, Transaction, _store._participant, noteIds, null, CancellationToken).ConfigureAwait(false);
            foreach (var noteId in destruction.Destroyed)
                _store.HintNote(noteId);
            Destroyed.AddRange(destruction.Destroyed);
        }

        /// <summary>The ids of every note the trash holds. Read once for a loop over many notes.</summary>
        public async Task<IReadOnlySet<string>> ReadHeldNoteIdsAsync()
        {
            var held = await ReadMapAsync(Connection, Transaction, NoteTrashKey, CancellationToken).ConfigureAwait(false);
            return held.Keys.ToHashSet(StringComparer.Ordinal);
        }

        /// <summary>
        /// Puts each stored note under its parent note and in its folder. The edit time and version stay because the
        /// note itself did not change. A note that is missing or already there is skipped. Returns the ids it moved.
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
                await _store.WriteStoredAsync(Connection, Transaction, noteId, stored, ct).ConfigureAwait(false);
                await _store.NotifyNoteWrittenAsync(Connection, Transaction, stored, true, ct).ConfigureAwait(false);
                _store.HintNote(noteId);
                done.Add(noteId);
            }

            PlacedCount += done.Count;
            return done;
        }

        /// <summary>One of the ids that already has a note row. Null when none has.</summary>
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
