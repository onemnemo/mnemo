using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Models.Trash;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Trash;

namespace Mnemo.Infrastructure.Services.Mindmap.Persistence;

/// <summary>
/// The trash half of the mindmap store: the writes that take a map or a folder out of the library
/// without destroying it, put it back, or finish the job.
/// </summary>
/// <remarks>
/// <para>
/// Held rows keep everything: revision, timestamps, folder membership, linked decks, and their search
/// index rows. Restoring is one column going back to null, so a recovered map is the same map, not a
/// re-imported copy.
/// </para>
/// <para>
/// A folder entry marks the folders in <c>LibraryFolders</c> and every map filed in them with the same
/// entry id. That makes a map row's mark ambiguous on its own, so the map half tells the two apart by
/// asking whether any folder row carries the same id: a folder capture always marks at least one
/// folder, an ordinary map capture never does.
/// </para>
/// </remarks>
public sealed partial class MindmapStore : IMindmapTrashStore
{
    /// <summary>How many ids one parameterized IN list carries, matching the search delta chunking.</summary>
    private const int TrashChunkSize = 400;

    public Task<TrashSnapshot?> PrepareMapAsync(string mapId, CancellationToken cancellationToken = default) =>
        ReadAsync(async connection =>
        {
            await using var cmd = connection.CreateCommand();
            cmd.CommandText = """
                SELECT m.Title, f.Name FROM Mindmaps m
                LEFT JOIN LibraryFolders f ON f.Id = m.FolderId AND f.TrashId IS NULL
                WHERE m.Id = $id AND m.TrashId IS NULL;
                """;
            cmd.Parameters.AddWithValue("$id", mapId);
            return await ReadMapSnapshotAsync(cmd, cancellationToken).ConfigureAwait(false);
        }, cancellationToken);

    public Task<TrashSnapshot?> CaptureMapAsync(string mapId, string entryId, CancellationToken cancellationToken = default) =>
        WriteAsync(async (writer, tx) =>
        {
            TrashSnapshot? snapshot;
            await using (var read = writer.CreateCommand())
            {
                read.Transaction = tx;
                // Reading the entry's own mark as well as a live row is what makes a second capture of
                // the same entry report the same thing rather than find nothing.
                read.CommandText = """
                    SELECT m.Title, f.Name FROM Mindmaps m
                    LEFT JOIN LibraryFolders f ON f.Id = m.FolderId AND f.TrashId IS NULL
                    WHERE m.Id = $id AND (m.TrashId IS NULL OR m.TrashId = $entry);
                    """;
                read.Parameters.AddWithValue("$id", mapId);
                read.Parameters.AddWithValue("$entry", entryId);
                snapshot = await ReadMapSnapshotAsync(read, cancellationToken).ConfigureAwait(false);
            }

            if (snapshot is null)
                return null;

            await using var mark = writer.CreateCommand();
            mark.Transaction = tx;
            mark.CommandText = "UPDATE Mindmaps SET TrashId = $entry WHERE Id = $id AND TrashId IS NULL;";
            mark.Parameters.AddWithValue("$id", mapId);
            mark.Parameters.AddWithValue("$entry", entryId);
            await mark.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);

            return snapshot;
        }, cancellationToken);

    public Task<TrashRestore> RestoreMapAsync(string entryId, CancellationToken cancellationToken = default) =>
        WriteAsync(async (writer, tx) =>
        {
            string? folderId;
            string? liveFolderId;
            string? liveFolderName;
            bool folderHeld;

            await using (var read = writer.CreateCommand())
            {
                read.Transaction = tx;
                read.CommandText = """
                    SELECT m.FolderId, live.Id, live.Name, held.Id FROM Mindmaps m
                    LEFT JOIN LibraryFolders live ON live.Id = m.FolderId AND live.TrashId IS NULL
                    LEFT JOIN LibraryFolders held ON held.Id = m.FolderId AND held.TrashId IS NOT NULL
                    WHERE m.TrashId = $entry
                    LIMIT 1;
                    """;
                read.Parameters.AddWithValue("$entry", entryId);

                await using var reader = await read.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
                if (!await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
                    return new TrashRestore(TrashRestoreOutcome.Missing);

                folderId = reader.IsDBNull(0) ? null : reader.GetString(0);
                liveFolderId = reader.IsDBNull(1) ? null : reader.GetString(1);
                liveFolderName = reader.IsDBNull(2) ? null : reader.GetString(2);
                folderHeld = !reader.IsDBNull(3);
            }

            // The folder is in the trash too. Rooting the map here would quietly undo the arrangement
            // the user is about to recover, so the map stays put and the caller is told to restore the
            // folder first.
            if (folderHeld)
                return new TrashRestore(TrashRestoreOutcome.BlockedByContainer);

            // The folder the map came from was deleted while the map sat in the trash. Rooting it is
            // the honest outcome: the map comes back, and the caller can say where it landed.
            var rooted = folderId is not null && liveFolderId is null;

            await using var clear = writer.CreateCommand();
            clear.Transaction = tx;
            clear.CommandText = rooted
                ? "UPDATE Mindmaps SET TrashId = NULL, FolderId = NULL WHERE TrashId = $entry;"
                : "UPDATE Mindmaps SET TrashId = NULL WHERE TrashId = $entry;";
            clear.Parameters.AddWithValue("$entry", entryId);
            await clear.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);

            return rooted
                ? new TrashRestore(TrashRestoreOutcome.Rooted)
                : new TrashRestore(TrashRestoreOutcome.Restored, liveFolderId, liveFolderName);
        }, cancellationToken);

    public Task PurgeMapAsync(string entryId, CancellationToken cancellationToken = default) =>
        WriteAsync(async (writer, tx) =>
        {
            await DestroyHeldMapsAsync(writer, tx, entryId, cancellationToken).ConfigureAwait(false);
        }, cancellationToken);

    public Task<bool> MapHoldsAsync(string entryId, CancellationToken cancellationToken = default) =>
        ReadAsync(async connection =>
        {
            await using var cmd = connection.CreateCommand();
            cmd.CommandText = """
                SELECT 1 FROM Mindmaps
                WHERE TrashId = $entry
                  AND NOT EXISTS (SELECT 1 FROM LibraryFolders WHERE TrashId = $entry)
                LIMIT 1;
                """;
            cmd.Parameters.AddWithValue("$entry", entryId);
            return await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) is not null;
        }, cancellationToken);

    public Task<IReadOnlyCollection<string>> HeldMapEntryIdsAsync(CancellationToken cancellationToken = default) =>
        ReadAsync(async connection =>
        {
            await using var cmd = connection.CreateCommand();
            cmd.CommandText = """
                SELECT DISTINCT m.TrashId FROM Mindmaps m
                WHERE m.TrashId IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM LibraryFolders f WHERE f.TrashId = m.TrashId);
                """;
            return (IReadOnlyCollection<string>)await ReadStringsAsync(cmd, cancellationToken).ConfigureAwait(false);
        }, cancellationToken);

    public Task ReleaseMapsAsync(IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken = default) =>
        WriteAsync(async (writer, tx) =>
        {
            await ClearMarksAsync(writer, tx, "Mindmaps", entryIds, cancellationToken).ConfigureAwait(false);
        }, cancellationToken);

    public Task<IReadOnlyList<string>> ListAllOwnedIdsAsync(CancellationToken cancellationToken = default) =>
        ReadAsync(async connection =>
        {
            await using var cmd = connection.CreateCommand();
            cmd.CommandText = "SELECT Id FROM Mindmaps;";
            return (IReadOnlyList<string>)await ReadStringsAsync(cmd, cancellationToken).ConfigureAwait(false);
        }, cancellationToken);

    public Task<MindmapDocument?> LoadAllOwnedAsync(string id, CancellationToken cancellationToken = default) =>
        ReadAsync(async connection =>
        {
            await using var cmd = connection.CreateCommand();
            cmd.CommandText = "SELECT Doc FROM Mindmaps WHERE Id = $id;";
            cmd.Parameters.AddWithValue("$id", id);

            var json = (string?)await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false);
            return json is null ? null : MindmapDocumentSerializer.Deserialize(json);
        }, cancellationToken);

    public Task<IReadOnlySet<string>> HeldMapIdsAsync(CancellationToken cancellationToken = default) =>
        ReadHeldIdsAsync("SELECT Id FROM Mindmaps WHERE TrashId IS NOT NULL;", cancellationToken);

    public Task<IReadOnlySet<string>> HeldFolderIdsAsync(CancellationToken cancellationToken = default) =>
        ReadHeldIdsAsync("SELECT Id FROM LibraryFolders WHERE TrashId IS NOT NULL;", cancellationToken);

    // ---- Folder capture, driven by the library's trash source on its own transaction --------------

    /// <summary>How many live maps are filed in the live subtree under <paramref name="rootId"/>.</summary>
    internal static async Task<int> CountLiveMapsInAsync(
        SqliteConnection writer, SqliteTransaction tx, string rootId, CancellationToken cancellationToken)
    {
        if (!await LibraryFolderSql.TableExistsAsync(writer, tx, "Mindmaps", cancellationToken).ConfigureAwait(false))
            return 0;

        await using var cmd = writer.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = $"""
            {LibraryFolderSql.LiveSubtreeSql}
            SELECT COUNT(*) FROM Mindmaps WHERE TrashId IS NULL AND FolderId IN (SELECT Id FROM Subtree);
            """;
        cmd.Parameters.AddWithValue("$id", rootId);
        return Convert.ToInt32(await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) ?? 0);
    }

    /// <summary>
    /// Marks every live map filed in a folder the entry holds, and returns how many the entry holds
    /// afterwards.
    /// </summary>
    internal static async Task<int> HoldMapsAsync(
        SqliteConnection writer, SqliteTransaction tx, string entryId, CancellationToken cancellationToken)
    {
        if (!await LibraryFolderSql.TableExistsAsync(writer, tx, "Mindmaps", cancellationToken).ConfigureAwait(false))
            return 0;

        await using (var mark = writer.CreateCommand())
        {
            mark.Transaction = tx;
            mark.CommandText = """
                UPDATE Mindmaps SET TrashId = $entry
                WHERE TrashId IS NULL
                  AND FolderId IN (SELECT Id FROM LibraryFolders WHERE TrashId = $entry);
                """;
            mark.Parameters.AddWithValue("$entry", entryId);
            await mark.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }

        await using var count = writer.CreateCommand();
        count.Transaction = tx;
        count.CommandText = "SELECT COUNT(*) FROM Mindmaps WHERE TrashId = $entry;";
        count.Parameters.AddWithValue("$entry", entryId);
        return Convert.ToInt32(await count.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) ?? 0);
    }

    internal static async Task RestoreMapsAsync(
        SqliteConnection writer, SqliteTransaction tx, string entryId, CancellationToken cancellationToken)
    {
        if (await LibraryFolderSql.TableExistsAsync(writer, tx, "Mindmaps", cancellationToken).ConfigureAwait(false))
            await ClearMarksAsync(writer, tx, "Mindmaps", [entryId], cancellationToken).ConfigureAwait(false);
    }

    internal static async Task ReleaseMapsAsync(
        SqliteConnection writer, SqliteTransaction tx, IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken)
    {
        if (await LibraryFolderSql.TableExistsAsync(writer, tx, "Mindmaps", cancellationToken).ConfigureAwait(false))
            await ClearMarksAsync(writer, tx, "Mindmaps", entryIds, cancellationToken).ConfigureAwait(false);
    }

    internal static async Task PurgeMapsAsync(
        SqliteConnection writer, SqliteTransaction tx, string entryId, CancellationToken cancellationToken)
    {
        if (await LibraryFolderSql.TableExistsAsync(writer, tx, "Mindmaps", cancellationToken).ConfigureAwait(false))
            await DestroyHeldMapsAsync(writer, tx, entryId, cancellationToken).ConfigureAwait(false);
    }

    private Task<IReadOnlySet<string>> ReadHeldIdsAsync(string sql, CancellationToken cancellationToken) =>
        ReadAsync(async connection =>
        {
            await using var cmd = connection.CreateCommand();
            cmd.CommandText = sql;
            var ids = await ReadStringsAsync(cmd, cancellationToken).ConfigureAwait(false);
            return (IReadOnlySet<string>)new HashSet<string>(ids, StringComparer.Ordinal);
        }, cancellationToken);

    private static async Task DestroyHeldMapsAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        string entryId,
        CancellationToken cancellationToken)
    {
        var mapIds = new List<string>();

        await using (var read = writer.CreateCommand())
        {
            read.Transaction = tx;
            read.CommandText = "SELECT Id FROM Mindmaps WHERE TrashId = $entry;";
            read.Parameters.AddWithValue("$entry", entryId);

            await using var reader = await read.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
            while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
                mapIds.Add(reader.GetString(0));
        }

        if (mapIds.Count == 0)
            return;

        for (var offset = 0; offset < mapIds.Count; offset += TrashChunkSize)
        {
            var chunk = mapIds.GetRange(offset, Math.Min(TrashChunkSize, mapIds.Count - offset));
            await using var clear = writer.CreateCommand();
            clear.Transaction = tx;

            var names = new List<string>(chunk.Count);
            for (var i = 0; i < chunk.Count; i++)
            {
                var name = $"$m{i}";
                names.Add(name);
                clear.Parameters.AddWithValue(name, chunk[i]);
            }

            clear.CommandText = $"DELETE FROM MindmapSearch WHERE MapId IN ({string.Join(", ", names)});";
            await clear.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }

        await using (var delete = writer.CreateCommand())
        {
            delete.Transaction = tx;
            delete.CommandText = "DELETE FROM Mindmaps WHERE TrashId = $entry;";
            delete.Parameters.AddWithValue("$entry", entryId);
            await delete.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }
    }

    private static async Task ClearMarksAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        string table,
        IReadOnlyCollection<string> entryIds,
        CancellationToken cancellationToken)
    {
        if (entryIds.Count == 0)
            return;

        var ids = new List<string>(entryIds);
        for (var offset = 0; offset < ids.Count; offset += TrashChunkSize)
        {
            var chunk = ids.GetRange(offset, Math.Min(TrashChunkSize, ids.Count - offset));
            await using var cmd = writer.CreateCommand();
            cmd.Transaction = tx;

            var names = new List<string>(chunk.Count);
            for (var i = 0; i < chunk.Count; i++)
            {
                var name = $"$e{i}";
                names.Add(name);
                cmd.Parameters.AddWithValue(name, chunk[i]);
            }

            cmd.CommandText = $"UPDATE {table} SET TrashId = NULL WHERE TrashId IN ({string.Join(", ", names)});";
            await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }
    }

    private static async Task<TrashSnapshot?> ReadMapSnapshotAsync(SqliteCommand cmd, CancellationToken cancellationToken)
    {
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        if (!await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            return null;

        var title = reader.IsDBNull(0) ? string.Empty : reader.GetString(0);
        var origin = reader.IsDBNull(1) ? null : reader.GetString(1);
        return new TrashSnapshot(title, origin, 0);
    }

    private static async Task<List<string>> ReadStringsAsync(SqliteCommand cmd, CancellationToken cancellationToken)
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
}
