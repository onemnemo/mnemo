using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Infrastructure.Storage;
using Mnemo.Core.Services;
using Mnemo.Sync;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

/// <summary>Each WriteAsync body commits as one atomic transaction on a single owned writer connection.</summary>
public sealed class FlashcardStore : IFlashcardStore, IAsyncDisposable
{
    private readonly string _connectionString;
    private readonly ILoggerService _logger;
    private readonly TimeProvider _time;
    private readonly ISyncChangeHints? _hints;
    private readonly IChangeOriginAccessor? _origin;
    private readonly SemaphoreSlim _writeGate = new(1, 1);
    private readonly SemaphoreSlim _initGate = new(1, 1);

    // Filled by the write in progress through HintAfterCommit. Guarded by _writeGate.
    private readonly List<(string Kind, string? Id)> _pendingHints = new();

    private SqliteConnection? _writer;
    private bool _initialized;

    public FlashcardStore(ILoggerService logger, string? databasePath = null, TimeProvider? time = null, ISyncChangeHints? hints = null, IChangeOriginAccessor? origin = null)
    {
        _logger = logger;
        _origin = origin;
        _time = time ?? TimeProvider.System;
        _hints = hints;
        var dbPath = databasePath ?? MnemoAppPaths.GetLocalUserDataFile("mnemo.db");
        var dbDir = Path.GetDirectoryName(dbPath);
        if (!string.IsNullOrWhiteSpace(dbDir))
            Directory.CreateDirectory(dbDir);
        _connectionString = $"Data Source={dbPath}";
    }

    /// <inheritdoc />
    public async Task InitializeAsync(CancellationToken cancellationToken = default)
    {
        if (_initialized)
            return;

        await _initGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        SqliteConnection? writer = null;
        try
        {
            if (_initialized)
                return;

            writer = new SqliteConnection(_connectionString);
            await writer.OpenAsync(cancellationToken).ConfigureAwait(false);
            await ApplyConnectionPragmasAsync(writer, cancellationToken, isWriter: true).ConfigureAwait(false);
            await NewerSchemaException.ThrowIfNewerAsync(writer, "FlashcardSchemaVersion", FlashcardStoreSchema.TargetVersion, cancellationToken).ConfigureAwait(false);

            await using (var cmd = writer.CreateCommand())
            {
                cmd.CommandText = FlashcardStoreSchema.CreateSql;
                await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
            }

            await EnsureSchemaVersionAsync(writer, cancellationToken).ConfigureAwait(false);
            await RepairReviewUidsAsync(writer, cancellationToken).ConfigureAwait(false);

            _writer = writer;
            _initialized = true;
        }
        catch (Exception ex)
        {
            // A refused or failed open must not keep the file locked.
            if (writer is not null)
                await writer.DisposeAsync().ConfigureAwait(false);
            _logger.Error("Flashcards", "Flashcard store initialization failed.", ex);
            throw;
        }
        finally
        {
            _initGate.Release();
        }
    }

    /// <inheritdoc />
    public event EventHandler<string?>? Committed;

    /// <inheritdoc />
    public async Task<T> ReadAsync<T>(Func<SqliteConnection, CancellationToken, Task<T>> read, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(read);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await using var connection = new SqliteConnection(_connectionString);
        await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
        await ApplyConnectionPragmasAsync(connection, cancellationToken, isWriter: false).ConfigureAwait(false);
        return await read(connection, cancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public Task WriteAsync(Func<SqliteConnection, SqliteTransaction, CancellationToken, Task> write, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(write);
        return WriteAsync(async (conn, tx, ct) =>
        {
            await write(conn, tx, ct).ConfigureAwait(false);
            return true;
        }, cancellationToken);
    }

    /// <inheritdoc />
    public async Task<T> WriteAsync<T>(Func<SqliteConnection, SqliteTransaction, CancellationToken, Task<T>> write, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(write);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        T result;
        bool changed;
        await _writeGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            var writer = _writer ?? throw new InvalidOperationException("Flashcard store writer connection is not available.");
            await using var tx = (SqliteTransaction)await writer.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
            try
            {
                var before = await TotalChangesAsync(writer, tx, cancellationToken).ConfigureAwait(false);
                result = await write(writer, tx, cancellationToken).ConfigureAwait(false);
                changed = await TotalChangesAsync(writer, tx, cancellationToken).ConfigureAwait(false) != before;
                await tx.CommitAsync(cancellationToken).ConfigureAwait(false);
                foreach (var kind in FlashcardSyncKinds.Rows)
                    _hints.TryChanged(kind);
                foreach (var (kind, id) in _pendingHints)
                    _hints.TryChanged(kind, id);
            }
            catch
            {
                await tx.RollbackAsync(CancellationToken.None).ConfigureAwait(false);
                throw;
            }
        }
        finally
        {
            _pendingHints.Clear();
            _writeGate.Release();
        }

        // Called after the gate is released so a slow handler does not hold up the next writer.
        if (changed)
            RaiseCommitted();
        return result;
    }

    private static async Task<long> TotalChangesAsync(SqliteConnection connection, SqliteTransaction tx, CancellationToken cancellationToken)
    {
        await using var cmd = connection.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT total_changes();";
        return Convert.ToInt64(await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false));
    }

    private void RaiseCommitted()
    {
        try
        {
            Committed?.Invoke(this, _origin?.Current);
        }
        catch (Exception ex)
        {
            _logger.Error("Flashcards", "A flashcard commit handler failed.", ex);
        }
    }

    /// <inheritdoc />
    public void HintAfterCommit(string kind, string? entityId = null)
    {
        if (_hints is not null)
            _pendingHints.Add((kind, entityId));
    }

    private static async Task ApplyConnectionPragmasAsync(SqliteConnection connection, CancellationToken cancellationToken, bool isWriter)
    {
        await using var cmd = connection.CreateCommand();
        // foreign_keys must be set per connection so ON DELETE CASCADE/SET NULL actually fire.
        cmd.CommandText = isWriter
            ? "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;"
            : "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;";
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    /// <remarks>The upgrade runs in one transaction so an interrupted run leaves the version it started on.</remarks>
    private async Task EnsureSchemaVersionAsync(SqliteConnection writer, CancellationToken cancellationToken)
    {
        await using var check = writer.CreateCommand();
        check.CommandText = "SELECT MAX(Version) FROM FlashcardSchemaVersion;";
        var current = await check.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false);
        var version = current is null || current == DBNull.Value ? 0 : Convert.ToInt32(current);
        if (version >= FlashcardStoreSchema.TargetVersion)
            return;

        await using var tx = (SqliteTransaction)await writer.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            foreach (var (table, column, definition) in FlashcardStoreSchema.AddedColumns)
            {
                if (await SqliteCommands.ColumnExistsAsync(writer, tx, table, column, cancellationToken).ConfigureAwait(false))
                    continue;

                await using var alter = writer.CreateCommand();
                alter.Transaction = tx;
                // Names come from a constant in this assembly. Callers never supply them.
                alter.CommandText = $"ALTER TABLE {table} ADD COLUMN {column} {definition};";
                await alter.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
            }

            await using (var indexes = writer.CreateCommand())
            {
                indexes.Transaction = tx;
                indexes.CommandText = FlashcardStoreSchema.CreateIndexesOverAddedColumnsSql;
                await indexes.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
            }

            var context = new FlashcardMigrationContext(writer, tx, _time, cancellationToken);
            foreach (var step in FlashcardStoreDataMigrations.Steps)
            {
                if (step.Version <= version)
                    continue;
                await step.ApplyAsync(context).ConfigureAwait(false);
            }

            await using (var insert = writer.CreateCommand())
            {
                insert.Transaction = tx;
                insert.CommandText = "INSERT OR IGNORE INTO FlashcardSchemaVersion (Version, AppliedAt) VALUES ($v, $at);";
                insert.Parameters.AddWithValue("$v", FlashcardStoreSchema.TargetVersion);
                insert.Parameters.AddWithValue("$at", FlashcardSqlMap.Ts(_time.GetUtcNow()));
                await insert.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
            }

            await tx.CommitAsync(cancellationToken).ConfigureAwait(false);
        }
        catch
        {
            await tx.RollbackAsync(CancellationToken.None).ConfigureAwait(false);
            throw;
        }
    }

    /// <summary>
    /// Gives reviews an older build appended since the last open their ids. Costs one index probe
    /// when there is nothing to do.
    /// </summary>
    private static async Task RepairReviewUidsAsync(SqliteConnection writer, CancellationToken cancellationToken)
    {
        if (!await FlashcardReviewUidBackfill.NeedsRunAsync(writer, cancellationToken).ConfigureAwait(false))
            return;

        await using var tx = (SqliteTransaction)await writer.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            await FlashcardReviewUidBackfill.RunAsync(writer, tx, cancellationToken).ConfigureAwait(false);
            await tx.CommitAsync(cancellationToken).ConfigureAwait(false);
        }
        catch
        {
            await tx.RollbackAsync(CancellationToken.None).ConfigureAwait(false);
            throw;
        }
    }

    /// <inheritdoc />
    public async ValueTask DisposeAsync()
    {
        if (_writer is not null)
        {
            await _writer.DisposeAsync().ConfigureAwait(false);
            _writer = null;
        }
        _writeGate.Dispose();
        _initGate.Dispose();
    }
}
