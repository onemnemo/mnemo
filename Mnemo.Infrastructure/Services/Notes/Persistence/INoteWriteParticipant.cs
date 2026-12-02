using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>
/// A store that keeps its own records in step with the notes, told after a note row is written and
/// inside the same transaction.
/// <para>
/// The participant must never call a public method of <see cref="NoteCommitStore"/> or of its own
/// store: the write gate is not re-entrant, so the call would wait on itself. It works on the
/// connection and transaction it is given and never changes the note.
/// </para>
/// </summary>
internal interface INoteWriteParticipant
{
    /// <summary>
    /// Called after <paramref name="note"/> has been written, with the body as stored. A failure other
    /// than cancellation is rolled back to a savepoint taken before the call, so it never fails the
    /// note write. Cancellation propagates and rolls the whole write back.
    /// <para>
    /// The blocks of a note stored as block rows are read only when <see cref="NeedsBodyAsync"/> answers true or the
    /// write may have added a database block. Otherwise <c>note.Blocks</c> is null.
    /// </para>
    /// </summary>
    Task OnNoteWrittenAsync(SqliteConnection connection, SqliteTransaction transaction, Note note, CancellationToken cancellationToken);

    /// <summary>Whether the next write of <paramref name="noteId"/> must come with its blocks. Only reads.</summary>
    Task<bool> NeedsBodyAsync(SqliteConnection connection, SqliteTransaction transaction, string noteId, CancellationToken cancellationToken) =>
        Task.FromResult(true);
}
