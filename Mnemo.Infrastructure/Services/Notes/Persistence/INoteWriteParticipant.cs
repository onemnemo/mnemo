using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>
/// A store that keeps its own records in step with the notes. It is called after a note row is written inside the
/// same transaction.
/// </summary>
/// <remarks>
/// It must use the given connection and transaction. It must never call a public method of
/// <see cref="NoteCommitStore"/> or of its own store because that call would wait forever for the write gate. It
/// never changes the note.
/// </remarks>
internal interface INoteWriteParticipant
{
    /// <summary>
    /// Called after <paramref name="note"/> was written, with the stored body. A failure is rolled back to a
    /// savepoint and does not fail the note write. Cancellation rolls the whole write back.
    /// </summary>
    Task OnNoteWrittenAsync(SqliteConnection connection, SqliteTransaction transaction, Note note, CancellationToken cancellationToken);

    /// <summary>
    /// Whether a write of <paramref name="noteId"/> must include its blocks even when it left the database blocks
    /// alone. Only reads.
    /// </summary>
    Task<bool> NeedsBodyAsync(SqliteConnection connection, SqliteTransaction transaction, string noteId, CancellationToken cancellationToken) =>
        Task.FromResult(true);
}
