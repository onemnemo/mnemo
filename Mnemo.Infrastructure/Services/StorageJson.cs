using System.IO;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;

namespace Mnemo.Infrastructure.Services;

/// <summary>
/// Reads and writes the JSON text of the Storage table as UTF-8 bytes. Going through a string makes the serializer
/// rent buffers several times the size of a long note, and the shared pool keeps those for the life of the app.
/// </summary>
internal static class StorageJson
{
    private const string SelectSql = "SELECT Value FROM Storage WHERE Key = $key";

    // The cast keeps the stored type as text, which older builds and json_extract read.
    private const string UpsertSql = "INSERT INTO Storage (Key, Value) VALUES ($key, CAST($value AS TEXT)) ON CONFLICT(Key) DO UPDATE SET Value = excluded.Value";

    public static async Task<(bool Found, T? Value)> ReadAsync<T>(
        SqliteConnection connection, SqliteTransaction? transaction, string key, CancellationToken cancellationToken)
    {
        var json = await ReadBytesAsync(connection, transaction, key, cancellationToken).ConfigureAwait(false);
        return json is null ? (false, default) : (true, JsonSerializer.Deserialize<T>(json));
    }

    /// <summary>Null when there is no value.</summary>
    public static async Task<byte[]?> ReadBytesAsync(
        SqliteConnection connection, SqliteTransaction? transaction, string key, CancellationToken cancellationToken)
    {
        await using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = SelectSql;
        command.Parameters.AddWithValue("$key", key);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        if (!await reader.ReadAsync(cancellationToken).ConfigureAwait(false) || reader.IsDBNull(0))
            return null;
        return reader.GetFieldValue<byte[]>(0);
    }

    public static T? Parse<T>(SqliteDataReader reader, int ordinal) =>
        JsonSerializer.Deserialize<T>(reader.GetFieldValue<byte[]>(ordinal));

    public static async Task WriteAsync(
        SqliteConnection connection, SqliteTransaction? transaction, string key, byte[] json, CancellationToken cancellationToken)
    {
        await using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = UpsertSql;
        command.Parameters.AddWithValue("$key", key);
        command.Parameters.AddWithValue("$value", json);
        await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    // A stream is written in small pieces. SerializeToUtf8Bytes would rent one buffer for the whole value.
    public static byte[] ToBytes<T>(T value)
    {
        using var stream = new MemoryStream();
        JsonSerializer.Serialize(stream, value);
        return stream.ToArray();
    }
}
