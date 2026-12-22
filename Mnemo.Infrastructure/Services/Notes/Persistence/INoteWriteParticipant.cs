using System.Collections.Generic;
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
    /// Called instead of <see cref="OnNoteWrittenAsync"/> when the databases in the body are the same as before.
    /// <c>note.Blocks</c> is null and says nothing about the body. A failure is handled the same way.
    /// </summary>
    Task OnNoteWrittenBesideDatabasesAsync(SqliteConnection connection, SqliteTransaction transaction, Note note, CancellationToken cancellationToken) =>
        Task.CompletedTask;

    /// <summary>
    /// Whether a write of <paramref name="noteId"/> must include its blocks even when it left the database blocks
    /// alone. Only reads.
    /// </summary>
    Task<bool> NeedsBodyAsync(SqliteConnection connection, SqliteTransaction transaction, string noteId, CancellationToken cancellationToken) =>
        Task.FromResult(true);

    /// <summary>
    /// The notes a purge of <paramref name="ids"/> has to destroy with them and the notes it must leave in the trash.
    /// A failure fails the whole purge.
    /// </summary>
    /// <param name="ids">The notes the purge was asked to destroy.</param>
    /// <param name="purgingEntryId">The trash entry being purged. Null for a hard delete.</param>
    Task<DestroyExpansion> ExpandDestroySetAsync(
        SqliteConnection connection,
        SqliteTransaction transaction,
        IReadOnlyCollection<string> ids,
        string? purgingEntryId,
        CancellationToken cancellationToken);

    /// <summary>
    /// Called after the notes in <paramref name="destroyed"/> are gone. Drops the records of those and of the
    /// <paramref name="detached"/> notes and deletes the <paramref name="databases"/>. A failure fails the whole
    /// purge.
    /// </summary>
    Task OnNotesDestroyedAsync(
        SqliteConnection connection,
        SqliteTransaction transaction,
        IReadOnlyCollection<string> destroyed,
        IReadOnlyCollection<string> detached,
        IReadOnlyCollection<string> databases,
        CancellationToken cancellationToken);

    /// <summary>Called after the trash took the notes, in the same transaction.</summary>
    Task OnNotesHeldAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> noteIds, CancellationToken cancellationToken) =>
        Task.CompletedTask;

    /// <summary>Called after the trash released the notes, in the same transaction.</summary>
    Task OnNotesReleasedAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> noteIds, CancellationToken cancellationToken) =>
        Task.CompletedTask;

    /// <summary>
    /// The notes among <paramref name="noteIds"/> that the participant owns. A folder capture must not hold them.
    /// Only reads.
    /// </summary>
    Task<IReadOnlySet<string>> FindOwnedNotesAsync(
        SqliteConnection connection,
        SqliteTransaction? transaction,
        IReadOnlyCollection<string> noteIds,
        CancellationToken cancellationToken);
}

/// <summary>What a purge destroys and what it leaves.</summary>
/// <param name="Destroy">Every note to destroy, the requested ones first.</param>
/// <param name="Detached">Notes the purge reached that stay in the trash because another entry holds them.</param>
/// <param name="Databases">The databases to delete with their rows. A database that still has a block in another note
/// is not among them.</param>
internal sealed record DestroyExpansion(IReadOnlyList<string> Destroy, IReadOnlyList<string> Detached, IReadOnlyList<string> Databases);
