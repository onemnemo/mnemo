using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.ExceptionServices;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>The hook other stores use to follow note writes.</summary>
public sealed partial class NoteCommitStore
{
    /// <summary>
    /// The storage key set when a participant failed and its records may be out of step with the
    /// notes. It is not a portable key, so a profile backup leaves it out.
    /// </summary>
    internal const string DatabasesRepairNeededKey = "databases_repair_needed";

    private const string ParticipantSavepoint = "note_participant";

    // Read on every note write and set once at start-up, from another thread.
    private volatile INoteWriteParticipant? _participant;

    /// <summary>The participant told about note writes, or null when none is attached.</summary>
    internal INoteWriteParticipant? Participant => _participant;

    /// <summary>
    /// Attaches the participant every later note write tells. Attach only once the participant's own
    /// tables exist; before that, writes behave as they do without one.
    /// </summary>
    internal void AttachParticipant(INoteWriteParticipant participant)
    {
        ArgumentNullException.ThrowIfNull(participant);
        _participant = participant;
    }

    /// <summary>
    /// Tells the participant about a note that may have its blocks in rows. The blocks are not read when the write left
    /// every database block alone, so a block save stays the size of the block.
    /// </summary>
    /// <param name="besideDatabases">Whether the write is known to have left every database block in the body alone.</param>
    private async Task NotifyNoteWrittenAsync(
        SqliteConnection conn, SqliteTransaction tx, StoredNote stored, bool besideDatabases, CancellationToken ct)
    {
        var participant = _participant;
        if (participant is null)
            return;

        var noteId = stored.Note.NoteId;
        if (stored.Note.Blocks is null && stored.BlockRows is not null)
        {
            if (besideDatabases && !await participant.NeedsBodyAsync(conn, tx, noteId, ct).ConfigureAwait(false))
            {
                await NotifyAsync(conn, tx, noteId, () => participant.OnNoteWrittenBesideDatabasesAsync(conn, tx, stored.Note, ct), ct).ConfigureAwait(false);
                return;
            }

            // Read again, since a block save changes the count of rows the caller holds.
            try
            {
                if (await ReadStoredAsync(conn, tx, noteId, ct).ConfigureAwait(false) is { } current)
                {
                    await FillBlocksAsync(conn, tx, noteId, current, ct).ConfigureAwait(false);
                    stored.Note.Blocks = current.Note.Blocks;
                }
            }
            catch (JsonException ex)
            {
                // A damaged body cannot say which databases it holds, and no blocks would read as none. The note write
                // goes on and the repair works the databases out later.
                await WriteValueAsync(conn, tx, DatabasesRepairNeededKey, true, CancellationToken.None).ConfigureAwait(false);
                _logger.Error("Databases", $"Note {noteId} could not be read for database bookkeeping; a repair is needed.", ex);
                return;
            }
        }

        await NotifyNoteWrittenAsync(conn, tx, stored.Note, ct).ConfigureAwait(false);
    }

    private static bool HoldsDatabaseBlock(IReadOnlyList<Block>? blocks) =>
        blocks is not null && blocks.Any(block => block.Type == BlockType.Database || HoldsDatabaseBlock(block.Children));

    private Task NotifyNoteWrittenAsync(SqliteConnection conn, SqliteTransaction tx, Note note, CancellationToken ct) =>
        _participant is { } participant
            ? NotifyAsync(conn, tx, note.NoteId, () => participant.OnNoteWrittenAsync(conn, tx, note, ct), ct)
            : Task.CompletedTask;

    /// <summary>
    /// Tells the participant about a note just written. The call runs inside a savepoint: when it
    /// throws anything but the caller's cancellation, the savepoint is undone, the failure is logged against the
    /// note id and the repair flag is set, and the note write goes on. If the savepoint cannot be
    /// undone the original exception is rethrown.
    /// </summary>
    private async Task NotifyAsync(SqliteConnection conn, SqliteTransaction tx, string noteId, Func<Task> notify, CancellationToken ct)
    {
        tx.Save(ParticipantSavepoint);
        try
        {
            await notify().ConfigureAwait(false);
            tx.Release(ParticipantSavepoint);
            return;
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            var original = ExceptionDispatchInfo.Capture(ex);
            try
            {
                tx.Rollback(ParticipantSavepoint);
                tx.Release(ParticipantSavepoint);
                await WriteValueAsync(conn, tx, DatabasesRepairNeededKey, true, CancellationToken.None).ConfigureAwait(false);
            }
            catch (Exception)
            {
                original.Throw();
            }

            _logger.Error("Databases", $"Database bookkeeping failed for note {noteId}; a repair is needed.", ex);
        }
    }

    /// <summary>
    /// Throws when no participant is attached but the database tables hold records, because a purge or a
    /// folder capture without the participant would orphan rows or hold row notes.
    /// </summary>
    internal static async Task RequireParticipantWhenRecordsExistAsync(
        SqliteConnection conn, SqliteTransaction? tx, INoteWriteParticipant? participant, CancellationToken ct)
    {
        if (participant is not null)
            return;

        foreach (var table in new[] { "Databases", "DatabaseRows" })
        {
            if (!await SqliteCommands.TableExistsAsync(conn, tx, table, ct).ConfigureAwait(false))
                continue;

            if (await SqliteCommands.ScalarAsync(conn, tx, $"SELECT 1 FROM {table} LIMIT 1;", ct).ConfigureAwait(false) is not null)
                throw new InvalidOperationException($"The {table} table holds records but no database participant is attached to the note store.");
        }
    }

    /// <summary>The notes a purge destroyed, with the ones it left in the trash.</summary>
    /// <param name="Destroyed">Every destroyed note id, the requested ones first.</param>
    /// <param name="Detached">Row notes another entry holds, which were released from their database instead.</param>
    /// <param name="Requested">How many ids the purge was asked to destroy.</param>
    internal sealed record NoteDestruction(IReadOnlyList<string> Destroyed, IReadOnlyList<string> Detached, int Requested)
    {
        /// <summary>Whether the purge took more notes than it was asked to.</summary>
        public bool Expanded => Destroyed.Count > Requested;
    }

    /// <summary>The stored note with its blocks, or null when there is none. A held note is returned too.</summary>
    internal static async Task<Note?> ReadNoteAsync(SqliteConnection conn, SqliteTransaction tx, string noteId, CancellationToken ct)
    {
        var stored = await ReadStoredAsync(conn, tx, noteId, ct).ConfigureAwait(false);
        if (stored is null)
            return null;
        await FillBlocksAsync(conn, tx, noteId, stored, ct).ConfigureAwait(false);
        return stored.Note;
    }

    /// <summary>Deletes storage rows by key in one statement.</summary>
    private static async Task DeleteKeysAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyCollection<string> keys, CancellationToken ct)
    {
        if (keys.Count == 0)
            return;

        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "DELETE FROM Storage WHERE Key IN (SELECT value FROM json_each($keys));";
        cmd.Parameters.AddWithValue("$keys", JsonSerializer.Serialize(keys));
        await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }
}
