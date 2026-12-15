using Microsoft.Data.Sqlite;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Common;

namespace Mnemo.Infrastructure.Storage;

public abstract class SqliteFeatureStore : IAsyncDisposable
{
    private readonly string _connectionString;
    private readonly string _area;
    private readonly string _schemaSql;
    private readonly string _pragmas;
    private readonly ILoggerService _logger;

    /// <summary>Where the store reports faults.</summary>
    protected ILoggerService Logger => _logger;
    private readonly SemaphoreSlim _writeGate = new(1, 1);
    private readonly SemaphoreSlim _initGate = new(1, 1);
    private SqliteConnection? _writer;
    private bool _initialized;

    protected SqliteFeatureStore(string area, string schemaSql, bool foreignKeys, ILoggerService logger, string? databasePath)
    {
        _area = area;
        _schemaSql = schemaSql;
        _pragmas = foreignKeys ? "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;" : "PRAGMA busy_timeout=5000;";
        _logger = logger;
        var dbPath = databasePath ?? MnemoAppPaths.GetLocalUserDataFile("mnemo.db");
        var dbDir = Path.GetDirectoryName(dbPath);
        if (!string.IsNullOrWhiteSpace(dbDir))
            Directory.CreateDirectory(dbDir);
        _connectionString = $"Data Source={dbPath}";
    }

    public async Task InitializeAsync(CancellationToken cancellationToken = default)
    {
        if (_initialized)
            return;

        await _initGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            if (_initialized)
                return;

            var writer = new SqliteConnection(_connectionString);
            await writer.OpenAsync(cancellationToken).ConfigureAwait(false);
            await ApplyPragmasAsync(writer, isWriter: true, cancellationToken).ConfigureAwait(false);
            await using (var cmd = writer.CreateCommand())
            {
                cmd.CommandText = _schemaSql;
                await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
            }

            _writer = writer;
            _initialized = true;
        }
        catch (Exception ex)
        {
            _logger.Error(_area, $"{_area} store initialization failed.", ex);
            throw;
        }
        finally
        {
            _initGate.Release();
        }
    }

    public async Task<T> ReadAsync<T>(
        Func<SqliteConnection, CancellationToken, Task<T>> read,
        CancellationToken cancellationToken = default)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await using var connection = new SqliteConnection(_connectionString);
        await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
        await ApplyPragmasAsync(connection, isWriter: false, cancellationToken).ConfigureAwait(false);
        return await read(connection, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Takes the write lock at once so it never fails on a stale snapshot.</summary>
    public async Task<T> WriteAsync<T>(
        Func<SqliteConnection, SqliteTransaction, CancellationToken, Task<T>> write,
        CancellationToken cancellationToken = default)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await _writeGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            var writer = _writer ?? throw new InvalidOperationException($"The {_area.ToLowerInvariant()} writer connection is not available.");
            await using var tx = (SqliteTransaction)await writer.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
            try
            {
                var before = await SqliteCommands.TotalChangesAsync(writer, tx, cancellationToken).ConfigureAwait(false);
                var result = await write(writer, tx, cancellationToken).ConfigureAwait(false);
                var changed = await SqliteCommands.TotalChangesAsync(writer, tx, cancellationToken).ConfigureAwait(false) != before;
                await tx.CommitAsync(cancellationToken).ConfigureAwait(false);
                OnWriteEnded(committed: true, changed);
                return result;
            }
            catch
            {
                await tx.RollbackAsync(CancellationToken.None).ConfigureAwait(false);
                OnWriteEnded(committed: false, changed: false);
                throw;
            }
        }
        finally
        {
            _writeGate.Release();
        }
    }

    /// <summary>Runs inside the write gate once a write has committed or rolled back. Must not throw.</summary>
    /// <param name="changed">Whether the write changed any row. A write that was refused after reading can commit
    /// without changes.</param>
    protected virtual void OnWriteEnded(bool committed, bool changed)
    {
    }

    private async Task ApplyPragmasAsync(SqliteConnection connection, bool isWriter, CancellationToken cancellationToken)
    {
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = isWriter ? "PRAGMA journal_mode=WAL; " + _pragmas : _pragmas;
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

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
