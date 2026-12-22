using System.Collections.Generic;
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
    /// A write to a note stored as block rows that left its database blocks alone calls
    /// <see cref="OnNoteWrittenBesideDatabasesAsync"/> instead, unless <see cref="NeedsBodyAsync"/> answers true.
    /// </para>
    /// </summary>
    Task OnNoteWrittenAsync(SqliteConnection connection, SqliteTransaction transaction, Note note, CancellationToken cancellationToken);

    /// <summary>
    /// Called instead of <see cref="OnNoteWrittenAsync"/> when the databases in the body are the same as before.
    /// <c>note.Blocks</c> is null and says nothing about the body. A failure is handled the same way.
    /// </summary>
    Task OnNoteWrittenBesideDatabasesAsync(SqliteConnection connection, SqliteTransaction transaction, Note note, CancellationToken cancellationToken) =>
        Task.CompletedTask;

    /// <summary>Whether a write of <paramref name="noteId"/> must come with its blocks even when it left the database blocks alone. Only reads.</summary>
    Task<bool> NeedsBodyAsync(SqliteConnection connection, SqliteTransaction transaction, string noteId, CancellationToken cancellationToken) =>
        Task.FromResult(true);

    /// <summary>
    /// Answers every note a purge of <paramref name="ids"/> has to destroy with them, and the notes it
    /// must leave in the trash instead. Runs with no savepoint: a failure fails the whole purge.
    /// </summary>
    /// <param name="ids">The notes the purge was asked to destroy.</param>
    /// <param name="purgingEntryId">The trash entry being purged, or null for a hard delete.</param>
    Task<DestroyExpansion> ExpandDestroySetAsync(
        SqliteConnection connection,
        SqliteTransaction transaction,
        IReadOnlyCollection<string> ids,
        string? purgingEntryId,
        CancellationToken cancellationToken);

    /// <summary>
    /// Called after the notes in <paramref name="destroyed"/> are gone, to drop the records that belonged
    /// to them and to the <paramref name="detached"/> notes, and the <paramref name="databases"/> the
    /// expansion named. Runs with no savepoint.
    /// </summary>
    Task OnNotesDestroyedAsync(
        SqliteConnection connection,
        SqliteTransaction transaction,
        IReadOnlyCollection<string> destroyed,
        IReadOnlyCollection<string> detached,
        IReadOnlyCollection<string> databases,
        CancellationToken cancellationToken);

    /// <summary>Called after the trash took the notes, inside the transaction that marked them held.</summary>
    Task OnNotesHeldAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> noteIds, CancellationToken cancellationToken) =>
        Task.CompletedTask;

    /// <summary>Called after the trash let go of the notes, inside the transaction that cleared their marks.</summary>
    Task OnNotesReleasedAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> noteIds, CancellationToken cancellationToken) =>
        Task.CompletedTask;

    /// <summary>
    /// The notes among <paramref name="noteIds"/> that the participant owns, which a folder capture must
    /// not hold. Only reads, and takes no savepoint.
    /// </summary>
    Task<IReadOnlySet<string>> FindOwnedNotesAsync(
        SqliteConnection connection,
        SqliteTransaction? transaction,
        IReadOnlyCollection<string> noteIds,
        CancellationToken cancellationToken);
}

/// <summary>What a purge destroys and what it detaches instead.</summary>
/// <param name="Destroy">Every note to destroy, the requested ones first.</param>
/// <param name="Detached">Notes a purge reached but another trash entry holds, which stay in that entry.</param>
/// <param name="Databases">The databases to delete with their rows. A database whose block lives on in another note is not among them.</param>
internal sealed record DestroyExpansion(IReadOnlyList<string> Destroy, IReadOnlyList<string> Detached, IReadOnlyList<string> Databases);
