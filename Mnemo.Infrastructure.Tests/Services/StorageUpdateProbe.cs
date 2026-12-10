using Microsoft.Data.Sqlite;

namespace Mnemo.Infrastructure.Tests.Services;

/// <summary>
/// Logs every UPDATE of a Storage row. A REPLACE deletes and reinserts, so it never fires an
/// update trigger, which is what separates an upsert from a replace.
/// </summary>
internal static class StorageUpdateProbe
{
    public static async Task InstallAsync(string databasePath)
    {
        await using var connection = Open(databasePath);
        await connection.OpenAsync();
        await using var command = connection.CreateCommand();
        command.CommandText =
            "CREATE TABLE UpdateLog (Key TEXT, OldValue TEXT);"
            + "CREATE TRIGGER StorageUpdated AFTER UPDATE ON Storage "
            + "BEGIN INSERT INTO UpdateLog (Key, OldValue) VALUES (OLD.Key, OLD.Value); END;";
        await command.ExecuteNonQueryAsync();
    }

    public static async Task<string?> ReadValueAsync(string databasePath, string key)
    {
        await using var connection = Open(databasePath);
        await connection.OpenAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT Value FROM Storage WHERE Key = $key";
        command.Parameters.AddWithValue("$key", key);
        return await command.ExecuteScalarAsync() as string;
    }

    public static async Task<List<string?>> OldValuesAsync(string databasePath, string key)
    {
        await using var connection = Open(databasePath);
        await connection.OpenAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT OldValue FROM UpdateLog WHERE Key = $key ORDER BY rowid";
        command.Parameters.AddWithValue("$key", key);
        var values = new List<string?>();
        await using var reader = await command.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            values.Add(reader.IsDBNull(0) ? null : reader.GetString(0));
        return values;
    }

    private static SqliteConnection Open(string databasePath) =>
        new($"Data Source={databasePath};Pooling=False");
}
