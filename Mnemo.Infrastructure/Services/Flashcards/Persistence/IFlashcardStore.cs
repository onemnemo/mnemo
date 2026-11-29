using Microsoft.Data.Sqlite;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

/// <summary>Repositories never own a connection. Multi-table writes go through WriteAsync so they commit atomically.</summary>
public interface IFlashcardStore
{
    Task InitializeAsync(CancellationToken cancellationToken = default);

    /// <summary>Reads are not serialized so several may run concurrently under WAL.</summary>
    Task<T> ReadAsync<T>(Func<SqliteConnection, CancellationToken, Task<T>> read, CancellationToken cancellationToken = default);

    Task WriteAsync(Func<SqliteConnection, SqliteTransaction, CancellationToken, Task> write, CancellationToken cancellationToken = default);

    Task<T> WriteAsync<T>(Func<SqliteConnection, SqliteTransaction, CancellationToken, Task<T>> write, CancellationToken cancellationToken = default);
}
