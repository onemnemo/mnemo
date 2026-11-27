using Microsoft.Data.Sqlite;

namespace Mnemo.Infrastructure.Storage;

/// <summary>One-statement SQLite helpers shared by the stores and migrations. A null <c>tx</c> leaves the command to join the connection's open transaction, if it has one.</summary>
internal static class SqliteCommands
{
    public static async Task ExecuteAsync(SqliteConnection conn, SqliteTransaction? tx, string sql, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        if (tx is not null)
            cmd.Transaction = tx;
        cmd.CommandText = sql;
        await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }

    public static Task ExecuteAsync(SqliteConnection conn, string sql, CancellationToken ct) =>
        ExecuteAsync(conn, null, sql, ct);

    public static async Task<object?> ScalarAsync(SqliteConnection conn, SqliteTransaction? tx, string sql, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        if (tx is not null)
            cmd.Transaction = tx;
        cmd.CommandText = sql;
        return await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false);
    }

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

    /// <summary>The column names of a table, compared ignoring case. Empty when the table is missing.</summary>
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
}
