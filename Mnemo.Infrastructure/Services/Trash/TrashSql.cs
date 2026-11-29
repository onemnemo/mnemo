using Microsoft.Data.Sqlite;

namespace Mnemo.Infrastructure.Services.Trash;

/// <summary>Tables above a kind are exclusions so one entry is never claimed twice.</summary>
internal static class TrashSql
{
    public const int ChunkSize = 400;

    public static async Task MarkAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        string table,
        IReadOnlyList<string> ids,
        string entryId,
        CancellationToken cancellationToken)
    {
        for (var offset = 0; offset < ids.Count; offset += ChunkSize)
        {
            var take = Math.Min(ChunkSize, ids.Count - offset);
            await using var cmd = writer.CreateCommand();
            cmd.Transaction = tx;

            var names = new List<string>(take);
            for (var i = 0; i < take; i++)
            {
                var name = $"$i{i}";
                names.Add(name);
                cmd.Parameters.AddWithValue(name, ids[offset + i]);
            }

            cmd.Parameters.AddWithValue("$entry", entryId);
            cmd.CommandText =
                $"UPDATE {table} SET TrashId = $entry WHERE TrashId IS NULL AND Id IN ({string.Join(", ", names)});";
            await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }
    }

    public static async Task ClearMarksAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        string table,
        IReadOnlyCollection<string> entryIds,
        CancellationToken cancellationToken)
    {
        if (entryIds.Count == 0)
            return;

        var ids = new List<string>(entryIds);
        for (var offset = 0; offset < ids.Count; offset += ChunkSize)
        {
            var take = Math.Min(ChunkSize, ids.Count - offset);
            await using var cmd = writer.CreateCommand();
            cmd.Transaction = tx;

            var names = new List<string>(take);
            for (var i = 0; i < take; i++)
            {
                var name = $"$e{i}";
                names.Add(name);
                cmd.Parameters.AddWithValue(name, ids[offset + i]);
            }

            cmd.CommandText = $"UPDATE {table} SET TrashId = NULL WHERE TrashId IN ({string.Join(", ", names)});";
            await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }
    }

    public static async Task<bool> HoldsAsync(
        SqliteConnection connection,
        string table,
        IReadOnlyList<string> above,
        string entryId,
        CancellationToken cancellationToken)
    {
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = $"SELECT 1 FROM {table} WHERE TrashId = $entry{Exclusions(above)} LIMIT 1;";
        cmd.Parameters.AddWithValue("$entry", entryId);
        return await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) is not null;
    }

    public static async Task<IReadOnlyCollection<string>> HeldEntryIdsAsync(
        SqliteConnection connection,
        string table,
        IReadOnlyList<string> above,
        CancellationToken cancellationToken)
    {
        var clauses = new List<string>(above.Count);
        foreach (var higher in above)
            clauses.Add($" AND NOT EXISTS (SELECT 1 FROM {higher} h WHERE h.TrashId = t.TrashId)");

        await using var cmd = connection.CreateCommand();
        cmd.CommandText = $"""
            SELECT DISTINCT t.TrashId FROM {table} t
            WHERE t.TrashId IS NOT NULL{string.Concat(clauses)};
            """;
        return await ReadStringsAsync(cmd, cancellationToken).ConfigureAwait(false);
    }

    public static async Task<List<string>> ReadStringsAsync(SqliteCommand cmd, CancellationToken cancellationToken)
    {
        var values = new List<string>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            if (!reader.IsDBNull(0))
                values.Add(reader.GetString(0));
        }

        return values;
    }

    public static async Task ExecuteForEntryAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        string sql,
        string entryId,
        CancellationToken cancellationToken)
    {
        await using var cmd = writer.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = sql;
        cmd.Parameters.AddWithValue("$entry", entryId);
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    public static async Task<int> CountForEntryAsync(
        SqliteConnection connection,
        SqliteTransaction? tx,
        string sql,
        string entryId,
        CancellationToken cancellationToken)
    {
        await using var cmd = connection.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = sql;
        cmd.Parameters.AddWithValue("$entry", entryId);
        return Convert.ToInt32(await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) ?? 0);
    }

    private static string Exclusions(IReadOnlyList<string> above)
    {
        if (above.Count == 0)
            return string.Empty;

        var clauses = new List<string>(above.Count);
        foreach (var table in above)
            clauses.Add($" AND NOT EXISTS (SELECT 1 FROM {table} WHERE TrashId = $entry)");

        return string.Concat(clauses);
    }
}
