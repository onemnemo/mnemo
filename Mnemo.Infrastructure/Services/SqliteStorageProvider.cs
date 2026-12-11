using System;
using System.IO;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Infrastructure.Common;
using Mnemo.Core.Models;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services;

public class SqliteStorageProvider : IStorageProvider
{
    /// <summary>Version 2 is written only by the library migration and older builds refuse it.</summary>
    private const int SchemaVersion = 2;

    /// <summary>Kept below SchemaVersion so the migration that writes version 2 still runs.</summary>
    private const int FirstOpenVersion = 1;

    private readonly string _connectionString;
    private readonly ILoggerService _logger;
    private readonly Lazy<Task> _initTask;

    public SqliteStorageProvider(ILoggerService logger, string? databasePath = null)
    {
        _logger = logger;
        var dbPath = databasePath ?? MnemoAppPaths.GetLocalUserDataFile("mnemo.db");
        var dbDir = Path.GetDirectoryName(dbPath);
        if (!string.IsNullOrWhiteSpace(dbDir))
        {
            Directory.CreateDirectory(dbDir);
        }
        _connectionString = $"Data Source={dbPath}";
        _initTask = new Lazy<Task>(() => InitializeDatabaseAsync());
    }

    private async Task EnsureInitializedAsync()
    {
        await _initTask.Value.ConfigureAwait(false);
    }

    /// <summary>
    /// Opens a connection with the same settings as the other stores.
    /// </summary>
    /// <remarks>
    /// busy_timeout makes a write wait for a lock held by another connection rather than fail at once
    /// with SQLITE_BUSY. Two instances on one database make that wait routine.
    /// </remarks>
    private async Task<SqliteConnection> OpenConnectionAsync()
    {
        var connection = new SqliteConnection(_connectionString);
        try
        {
            await connection.OpenAsync(CancellationToken.None).ConfigureAwait(false);

            using var pragma = connection.CreateCommand();
            pragma.CommandText = "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;";
            await pragma.ExecuteNonQueryAsync(CancellationToken.None).ConfigureAwait(false);

            return connection;
        }
        catch
        {
            // The caller never receives it so nothing else disposes it.
            connection.Dispose();
            throw;
        }
    }

    private async Task InitializeDatabaseAsync()
    {
        try
        {
            using var connection = await OpenConnectionAsync().ConfigureAwait(false);
            using var command = connection.CreateCommand();

            command.CommandText = "CREATE TABLE IF NOT EXISTS Storage (Key TEXT PRIMARY KEY, Value TEXT)";
            await command.ExecuteNonQueryAsync(CancellationToken.None).ConfigureAwait(false);

            command.CommandText = "CREATE TABLE IF NOT EXISTS DbVersion (Version INTEGER PRIMARY KEY, AppliedAt TEXT)";
            await command.ExecuteNonQueryAsync(CancellationToken.None).ConfigureAwait(false);

            command.CommandText = "SELECT MAX(Version) FROM DbVersion";
            var storedObj = await command.ExecuteScalarAsync(CancellationToken.None).ConfigureAwait(false);

            // MAX over an empty table is NULL.
            var stored = storedObj is null or DBNull ? 0 : Convert.ToInt32(storedObj);

            // Written by a newer build. Going on would write over data this build does not understand.
            if (stored > SchemaVersion)
            {
                throw new InvalidOperationException(
                    $"This database was written by a newer version of Mnemo (schema {stored}, and this build "
                    + $"understands {SchemaVersion}). Update Mnemo, or start it against a different data folder.");
            }

            if (stored == 0)
            {
                command.CommandText = "INSERT INTO DbVersion (Version, AppliedAt) VALUES ($version, $date)";
                command.Parameters.Clear();
                command.Parameters.AddWithValue("$version", FirstOpenVersion);
                command.Parameters.AddWithValue("$date", DateTime.UtcNow.ToString("O"));
                await command.ExecuteNonQueryAsync(CancellationToken.None).ConfigureAwait(false);
            }
        }
        catch (Exception ex)
        {
            _logger.Error("Storage", "Storage database initialization failed.", ex);
            throw;
        }
    }

    public async Task<Result> SaveAsync<T>(string key, T data)
    {
        try
        {
            await EnsureInitializedAsync().ConfigureAwait(false);
            // Serializing a large note blocks the UI thread so it runs on the thread pool.
            var json = await Task.Run(() => StorageJson.ToBytes(data)).ConfigureAwait(false);
            using var connection = await OpenConnectionAsync().ConfigureAwait(false);
            await StorageJson.WriteAsync(connection, null, key, json, CancellationToken.None).ConfigureAwait(false);
            return Result.Success();
        }
        catch (Exception ex)
        {
            _logger.Error("Storage", $"Failed to save data for key: {key}", ex);
            return Result.Failure($"Failed to save data for key: {key}", ex);
        }
    }

    public async Task<Result<T?>> LoadAsync<T>(string key)
    {
        try
        {
            await EnsureInitializedAsync().ConfigureAwait(false);
            using var connection = await OpenConnectionAsync().ConfigureAwait(false);
            var (found, data) = await StorageJson.ReadAsync<T>(connection, null, key, CancellationToken.None).ConfigureAwait(false);
            return found ? Result<T?>.Success(data) : Result<T?>.Failure("Key not found");
        }
        catch (Exception ex)
        {
            _logger.Error("Storage", $"Failed to load data for key: {key}", ex);
            return Result<T?>.Failure($"Failed to load data for key: {key}", ex);
        }
    }

    public async Task<Result> DeleteAsync(string key)
    {
        try
        {
            await EnsureInitializedAsync().ConfigureAwait(false);
            using var connection = await OpenConnectionAsync().ConfigureAwait(false);
            await DeleteRowAsync(connection, null, key).ConfigureAwait(false);
            return Result.Success();
        }
        catch (Exception ex)
        {
            _logger.Error("Storage", $"Failed to delete data for key: {key}", ex);
            return Result.Failure($"Failed to delete data for key: {key}", ex);
        }
    }

    public async Task<Result<bool>> ReplaceAsync(string key, JsonElement? value, Func<JsonElement?, bool> unchanged)
    {
        try
        {
            await EnsureInitializedAsync().ConfigureAwait(false);
            using var connection = await OpenConnectionAsync().ConfigureAwait(false);
            // Takes the write lock at once so nothing is written between the read and the write below.
            await using var tx = connection.BeginTransaction();
            var (_, stored) = await StorageJson.ReadAsync<JsonElement?>(connection, tx, key, CancellationToken.None).ConfigureAwait(false);
            if (!unchanged(stored))
                return Result<bool>.Success(false);

            if (value is { } next)
                await StorageJson.WriteAsync(connection, tx, key, StorageJson.ToBytes(next), CancellationToken.None).ConfigureAwait(false);
            else
                await DeleteRowAsync(connection, tx, key).ConfigureAwait(false);
            await tx.CommitAsync().ConfigureAwait(false);
            return Result<bool>.Success(true);
        }
        catch (Exception ex)
        {
            _logger.Error("Storage", $"Failed to replace data for key: {key}", ex);
            return Result<bool>.Failure($"Failed to replace data for key: {key}", ex);
        }
    }

    private static async Task DeleteRowAsync(SqliteConnection connection, SqliteTransaction? transaction, string key)
    {
        await using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = "DELETE FROM Storage WHERE Key = $key";
        command.Parameters.AddWithValue("$key", key);
        await command.ExecuteNonQueryAsync().ConfigureAwait(false);
    }
}

