using Microsoft.Data.Sqlite;

namespace Mnemo.Infrastructure.Storage;

/// <summary>A null tx lets the command join the connection's open transaction if it has one.</summary>
internal static class SqliteCommands
{
    /// <summary>Runs the statement and answers how many rows it changed.</summary>
    public static async Task<int> ExecuteAsync(
        SqliteConnection conn, SqliteTransaction? tx, string sql, CancellationToken ct, params (string Name, object? Value)[] parameters)
    {
        await using var cmd = Create(conn, tx, sql, parameters);
        return await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }

    public static Task ExecuteAsync(SqliteConnection conn, string sql, CancellationToken ct) =>
        ExecuteAsync(conn, null, sql, ct);

    public static async Task<object?> ScalarAsync(
        SqliteConnection conn, SqliteTransaction? tx, string sql, CancellationToken ct, params (string Name, object? Value)[] parameters)
    {
        await using var cmd = Create(conn, tx, sql, parameters);
        return await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false);
    }

    /// <summary>What <paramref name="read"/> makes of each row, in the order of the query.</summary>
    public static async Task<List<T>> ListAsync<T>(
        SqliteConnection conn, SqliteTransaction? tx, string sql, Func<SqliteDataReader, T> read, CancellationToken ct, params (string Name, object? Value)[] parameters)
    {
        await using var cmd = Create(conn, tx, sql, parameters);
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        var rows = new List<T>();
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
            rows.Add(read(reader));
        return rows;
    }

    private static SqliteCommand Create(SqliteConnection conn, SqliteTransaction? tx, string sql, (string Name, object? Value)[] parameters)
    {
        var cmd = conn.CreateCommand();
        if (tx is not null)
            cmd.Transaction = tx;
        cmd.CommandText = sql;
        foreach (var (name, value) in parameters)
            cmd.Parameters.AddWithValue(name, value ?? DBNull.Value);
        return cmd;
    }

    /// <summary>The rows this connection has changed since it opened.</summary>
    public static async Task<long> TotalChangesAsync(SqliteConnection conn, SqliteTransaction? tx, CancellationToken ct) =>
        (long)(await ScalarAsync(conn, tx, "SELECT total_changes();", ct).ConfigureAwait(false))!;

    public static async Task<bool> TableExistsAsync(SqliteConnection conn, SqliteTransaction? tx, string table, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        if (tx is not null)
            cmd.Transaction = tx;
        cmd.CommandText = "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = $name LIMIT 1;";
        cmd.Parameters.AddWithValue("$name", table);
        return await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false) is not null;
    }

    public static Task<bool> TableExistsAsync(SqliteConnection conn, string table, CancellationToken ct) =>
        TableExistsAsync(conn, null, table, ct);

    /// <summary>Empty when the table is missing.</summary>
    public static async Task<HashSet<string>> ColumnsAsync(SqliteConnection conn, SqliteTransaction? tx, string table, CancellationToken ct)
    {
        var columns = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        await using var cmd = conn.CreateCommand();
        if (tx is not null)
            cmd.Transaction = tx;
        cmd.CommandText = $"SELECT name FROM pragma_table_info('{table}');";
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
            columns.Add(reader.GetString(0));
        return columns;
    }

    public static async Task<bool> ColumnExistsAsync(SqliteConnection conn, SqliteTransaction? tx, string table, string column, CancellationToken ct) =>
        (await ColumnsAsync(conn, tx, table, ct).ConfigureAwait(false)).Contains(column);

    /// <summary>Runs the ALTER that adds a column unless the column is there, tolerating another instance adding it first.</summary>
    public static async Task AddColumnOnceAsync(SqliteConnection conn, string table, string column, string sql, CancellationToken ct)
    {
        if (await ColumnExistsAsync(conn, null, table, column, ct).ConfigureAwait(false))
            return;

        try
        {
            await ExecuteAsync(conn, sql, ct).ConfigureAwait(false);
        }
        catch (SqliteException ex) when (ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase))
        {
            // Another instance added it between the probe and the ALTER.
        }
    }
}
