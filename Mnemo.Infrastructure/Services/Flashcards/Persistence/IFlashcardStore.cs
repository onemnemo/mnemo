using System;
using Microsoft.Data.Sqlite;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

/// <summary>Repositories never own a connection. Multi-table writes go through WriteAsync so they commit atomically.</summary>
public interface IFlashcardStore
{
    /// <summary>
    /// Raised after a write commits with the origin of the writing window, or null. A handler that throws is logged.
    /// </summary>
    event EventHandler<string?>? Committed;

    Task InitializeAsync(CancellationToken cancellationToken = default);

    /// <summary>Reads are not serialized so several may run concurrently under WAL.</summary>
    Task<T> ReadAsync<T>(Func<SqliteConnection, CancellationToken, Task<T>> read, CancellationToken cancellationToken = default);

    Task WriteAsync(Func<SqliteConnection, SqliteTransaction, CancellationToken, Task> write, CancellationToken cancellationToken = default);

    Task<T> WriteAsync<T>(Func<SqliteConnection, SqliteTransaction, CancellationToken, Task<T>> write, CancellationToken cancellationToken = default);

    /// <summary>
    /// Called inside a write. Hints <paramref name="kind"/> to sync once that write commits and drops the hint if the
    /// write rolls back. The row kinds do not need this because a write that changed something hints them.
    /// </summary>
    void HintAfterCommit(string kind, string? entityId = null) { }
}
