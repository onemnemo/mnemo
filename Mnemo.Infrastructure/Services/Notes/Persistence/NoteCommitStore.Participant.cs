using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.ExceptionServices;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>The hook other stores use to follow note writes.</summary>
public sealed partial class NoteCommitStore
{
    /// <summary>
    /// The storage key set when a participant failed and its records may no longer match the notes. It is not a
    /// portable key so a profile backup leaves it out.
    /// </summary>
    internal const string DatabasesRepairNeededKey = "databases_repair_needed";

    private const string ParticipantSavepoint = "note_participant";

    // Read on every note write. Set once at start-up from another thread.
    private volatile INoteWriteParticipant? _participant;

    /// <summary>Null when no participant is attached.</summary>
    internal INoteWriteParticipant? Participant => _participant;

    /// <summary>Attaches the participant for all later note writes. Its own tables must exist first.</summary>
    internal void AttachParticipant(INoteWriteParticipant participant)
    {
        ArgumentNullException.ThrowIfNull(participant);
        _participant = participant;
    }

    /// <summary>
    /// Calls the participant for a written note. The blocks are only read when the write may have changed a database
    /// block. This keeps saving one block cheap.
    /// </summary>
    /// <param name="besideDatabases">True when the write left every database block in the body alone.</param>
    private async Task NotifyNoteWrittenAsync(
        SqliteConnection conn, SqliteTransaction tx, StoredNote stored, IReadOnlyList<Block>? added, CancellationToken ct)
    {
        var participant = _participant;
        if (participant is null)
            return;

        var noteId = stored.Note.NoteId;
        if (stored.Note.Blocks is null && stored.BlockRows is not null
            && (HoldsDatabaseBlock(added) || await participant.NeedsBodyAsync(conn, tx, noteId, ct).ConfigureAwait(false)))
        {
            // Read again because a block save changes the row count the caller holds.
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
                // A damaged body cannot say which databases it holds and an empty list would read as none. The note
                // write goes on and the repair finds the databases later.
                await WriteValueAsync(conn, tx, DatabasesRepairNeededKey, true, CancellationToken.None).ConfigureAwait(false);
                _logger.Error("Databases", $"Note {noteId} could not be read for database bookkeeping; a repair is needed.", ex);
                return;
            }
        }

        await NotifyNoteWrittenAsync(conn, tx, stored.Note, ct).ConfigureAwait(false);
    }

    private static bool HoldsDatabaseBlock(IReadOnlyList<Block>? blocks) =>
        blocks is not null && blocks.Any(block => block.Type == BlockType.Database || HoldsDatabaseBlock(block.Children));

    /// <summary>
    /// Tells the participant about a note just written. The call runs inside a savepoint: when it
    /// throws anything but the caller's cancellation, the savepoint is undone, the failure is logged against the
    /// note id and the repair flag is set, and the note write goes on. If the savepoint cannot be
    /// undone the original exception is rethrown.
    /// </summary>
    private async Task NotifyNoteWrittenAsync(SqliteConnection conn, SqliteTransaction tx, Note note, CancellationToken ct)
    {
        var participant = _participant;
        if (participant is null)
            return;

        tx.Save(ParticipantSavepoint);
        try
        {
            await participant.OnNoteWrittenAsync(conn, tx, note, ct).ConfigureAwait(false);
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

            _logger.Error("Databases", $"Database bookkeeping failed for note {note.NoteId}; a repair is needed.", ex);
        }
    }
}
