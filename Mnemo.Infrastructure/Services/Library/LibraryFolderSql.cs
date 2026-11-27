using System.Globalization;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Library;
using Mnemo.Infrastructure.Services.Trash;

namespace Mnemo.Infrastructure.Services.Library;

/// <summary>What a folder write did. Every module's folder writes go through <see cref="LibraryFolderSql.UpsertAsync"/>.</summary>
public enum LibraryFolderWrite
{
    Written,
    HeldByTrash,
    WouldLoop,
}

/// <summary>
/// The statements on <c>LibraryFolders</c>, taking the caller's connection so a module can write a
/// folder inside its own transaction.
/// </summary>
public static class LibraryFolderSql
{
    private const string Columns = "Id, ParentId, Name, SortOrder, CreatedAt, UpdatedAt";

    /// <summary>A CTE named Subtree: the live folder $id and every live folder beneath it.</summary>
    public const string LiveSubtreeSql = """
        WITH RECURSIVE Subtree(Id) AS (
            SELECT Id FROM LibraryFolders WHERE Id = $id AND TrashId IS NULL
            UNION
            SELECT child.Id FROM LibraryFolders child
            JOIN Subtree s ON child.ParentId = s.Id
            WHERE child.TrashId IS NULL
        )
        """;

    /// <summary>The same walk, also stepping through rows the entry $entry already holds.</summary>
    public const string EntrySubtreeSql = """
        WITH RECURSIVE Subtree(Id) AS (
            SELECT Id FROM LibraryFolders WHERE Id = $id AND (TrashId IS NULL OR TrashId = $entry)
            UNION
            SELECT child.Id FROM LibraryFolders child
            JOIN Subtree s ON child.ParentId = s.Id
            WHERE child.TrashId IS NULL OR child.TrashId = $entry
        )
        """;

    public static string Timestamp(DateTimeOffset value) =>
        value.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture);

    public static async Task<IReadOnlyList<LibraryFolder>> ListLiveAsync(
        SqliteConnection connection,
        SqliteTransaction? transaction,
        CancellationToken cancellationToken)
    {
        await using var cmd = connection.CreateCommand();
        if (transaction is not null)
            cmd.Transaction = transaction;
        cmd.CommandText = $"SELECT {Columns} FROM LibraryFolders WHERE TrashId IS NULL ORDER BY SortOrder, Name;";
        return await ReadFoldersAsync(cmd, cancellationToken).ConfigureAwait(false);
    }

    public static async Task<LibraryFolder?> GetLiveAsync(
        SqliteConnection connection,
        SqliteTransaction? transaction,
        string id,
        CancellationToken cancellationToken)
    {
        await using var cmd = connection.CreateCommand();
        if (transaction is not null)
            cmd.Transaction = transaction;
        cmd.CommandText = $"SELECT {Columns} FROM LibraryFolders WHERE Id = $id AND TrashId IS NULL;";
        cmd.Parameters.AddWithValue("$id", id);
        var rows = await ReadFoldersAsync(cmd, cancellationToken).ConfigureAwait(false);
        return rows.Count == 0 ? null : rows[0];
    }

    /// <summary>
    /// Writes a folder. A row the trash holds is left alone. A parent the trash holds files the folder
    /// at the root, and a parent that does not exist yet is kept because an import can write a child
    /// before its parent. Create time survives an update.
    /// </summary>
    public static async Task<LibraryFolderWrite> UpsertAsync(
        SqliteConnection connection,
        SqliteTransaction transaction,
        LibraryFolder folder,
        CancellationToken cancellationToken)
    {
        var rows = await ReadParentsAsync(connection, transaction, cancellationToken).ConfigureAwait(false);
        if (rows.TryGetValue(folder.Id, out var existing) && existing.TrashId is not null)
            return LibraryFolderWrite.HeldByTrash;

        var parentId = string.IsNullOrEmpty(folder.ParentId) ? null : folder.ParentId;
        if (parentId is not null && rows.TryGetValue(parentId, out var parent) && parent.TrashId is not null)
            parentId = null;

        var parentById = new Dictionary<string, string?>(StringComparer.Ordinal);
        foreach (var (key, value) in rows)
            parentById[key] = value.ParentId;
        if (LibraryTree.IsSelfOrDescendant(parentById, folder.Id, parentId))
            return LibraryFolderWrite.WouldLoop;

        await using var cmd = connection.CreateCommand();
        cmd.Transaction = transaction;
        cmd.CommandText = """
            INSERT INTO LibraryFolders (Id, ParentId, Name, SortOrder, CreatedAt, UpdatedAt)
            VALUES ($id, $parent, $name, $sort, $created, $updated)
            ON CONFLICT(Id) DO UPDATE SET
                ParentId = excluded.ParentId, Name = excluded.Name,
                SortOrder = excluded.SortOrder, UpdatedAt = excluded.UpdatedAt
            WHERE LibraryFolders.TrashId IS NULL;
            """;
        cmd.Parameters.AddWithValue("$id", folder.Id);
        cmd.Parameters.AddWithValue("$parent", (object?)parentId ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$name", folder.Name);
        cmd.Parameters.AddWithValue("$sort", folder.SortOrder);
        cmd.Parameters.AddWithValue("$created", Timestamp(folder.CreatedAt));
        cmd.Parameters.AddWithValue("$updated", Timestamp(folder.UpdatedAt));
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        return LibraryFolderWrite.Written;
    }

    /// <summary>
    /// Deletes a live folder outright. Direct children, live or held, move to the root so nothing is
    /// destroyed with it. Items that named the folder read as being at the root.
    /// </summary>
    public static async Task<bool> DeleteAsync(
        SqliteConnection connection,
        SqliteTransaction transaction,
        string id,
        CancellationToken cancellationToken)
    {
        await using (var lift = connection.CreateCommand())
        {
            lift.Transaction = transaction;
            lift.CommandText = """
                UPDATE LibraryFolders SET ParentId = NULL
                WHERE ParentId = $id AND EXISTS (SELECT 1 FROM LibraryFolders WHERE Id = $id AND TrashId IS NULL);
                """;
            lift.Parameters.AddWithValue("$id", id);
            await lift.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }

        await using var cmd = connection.CreateCommand();
        cmd.Transaction = transaction;
        cmd.CommandText = "DELETE FROM LibraryFolders WHERE Id = $id AND TrashId IS NULL;";
        cmd.Parameters.AddWithValue("$id", id);
        return await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false) > 0;
    }

    /// <summary>The position after the last live child of <paramref name="parentId"/>.</summary>
    public static async Task<int> NextSortOrderAsync(
        SqliteConnection connection,
        SqliteTransaction? transaction,
        string? parentId,
        CancellationToken cancellationToken)
    {
        await using var cmd = connection.CreateCommand();
        if (transaction is not null)
            cmd.Transaction = transaction;
        cmd.CommandText = """
            SELECT COALESCE(MAX(SortOrder), -1) + 1 FROM LibraryFolders
            WHERE TrashId IS NULL AND ((ParentId IS NULL AND $parent IS NULL) OR ParentId = $parent);
            """;
        cmd.Parameters.AddWithValue("$parent", (object?)parentId ?? DBNull.Value);
        return Convert.ToInt32(await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false), CultureInfo.InvariantCulture);
    }

    /// <summary>Every folder the trash holds, mapped to the entry that holds it.</summary>
    internal static async Task<Dictionary<string, string>> HeldFolderIdsAsync(
        SqliteConnection connection,
        SqliteTransaction? transaction,
        CancellationToken cancellationToken)
    {
        var held = new Dictionary<string, string>(StringComparer.Ordinal);
        await using var cmd = connection.CreateCommand();
        if (transaction is not null)
            cmd.Transaction = transaction;
        cmd.CommandText = "SELECT Id, TrashId FROM LibraryFolders WHERE TrashId IS NOT NULL;";
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            held[reader.GetString(0)] = reader.GetString(1);
        return held;
    }

    /// <summary>The ids of the entries that hold at least one folder.</summary>
    internal static async Task<HashSet<string>> HeldFolderEntryIdsAsync(
        SqliteConnection connection,
        SqliteTransaction? transaction,
        CancellationToken cancellationToken)
    {
        var entries = new HashSet<string>(StringComparer.Ordinal);
        await using var cmd = connection.CreateCommand();
        if (transaction is not null)
            cmd.Transaction = transaction;
        cmd.CommandText = "SELECT DISTINCT TrashId FROM LibraryFolders WHERE TrashId IS NOT NULL;";
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            entries.Add(reader.GetString(0));
        return entries;
    }

    /// <summary>The folders one trash entry holds.</summary>
    internal static async Task<HashSet<string>> FolderIdsHeldByAsync(
        SqliteConnection connection,
        SqliteTransaction? transaction,
        string entryId,
        CancellationToken cancellationToken)
    {
        await using var cmd = connection.CreateCommand();
        if (transaction is not null)
            cmd.Transaction = transaction;
        cmd.CommandText = "SELECT Id FROM LibraryFolders WHERE TrashId = $entry;";
        cmd.Parameters.AddWithValue("$entry", entryId);
        return [.. await TrashSql.ReadStringsAsync(cmd, cancellationToken).ConfigureAwait(false)];
    }

    /// <summary>Every folder id mapped to its parent and trash mark, held rows included.</summary>
    internal static async Task<Dictionary<string, (string? ParentId, string? TrashId)>> ReadParentsAsync(
        SqliteConnection connection,
        SqliteTransaction? transaction,
        CancellationToken cancellationToken)
    {
        var map = new Dictionary<string, (string?, string?)>(StringComparer.Ordinal);
        await using var cmd = connection.CreateCommand();
        if (transaction is not null)
            cmd.Transaction = transaction;
        cmd.CommandText = "SELECT Id, ParentId, TrashId FROM LibraryFolders;";
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            map[reader.GetString(0)] = (
                reader.IsDBNull(1) ? null : reader.GetString(1),
                reader.IsDBNull(2) ? null : reader.GetString(2));
        }

        return map;
    }

    private static async Task<IReadOnlyList<LibraryFolder>> ReadFoldersAsync(
        SqliteCommand cmd,
        CancellationToken cancellationToken)
    {
        var folders = new List<LibraryFolder>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            folders.Add(new LibraryFolder(
                reader.GetString(0),
                reader.IsDBNull(1) ? null : reader.GetString(1),
                reader.GetString(2),
                reader.GetInt32(3),
                ParseTimestamp(reader.GetString(4)),
                ParseTimestamp(reader.GetString(5))));
        }

        return folders;
    }

    private static DateTimeOffset ParseTimestamp(string value) =>
        DateTimeOffset.TryParse(value, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var parsed)
            ? parsed
            : DateTimeOffset.MinValue;
}
