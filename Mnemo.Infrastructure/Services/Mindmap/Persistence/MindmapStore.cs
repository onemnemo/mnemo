using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Infrastructure.Storage;
using Mnemo.Core.Identity;
using Mnemo.Core.Models.Library;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Services;
using Mnemo.Sync;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Sync.Adapters;

namespace Mnemo.Infrastructure.Services.Mindmap.Persistence;

/// <summary>Each save commits the document row and its FTS rows in one transaction.</summary>
public sealed partial class MindmapStore : IMindmapStore, IAsyncDisposable
{
    private const string DateFormat = "O";

    private readonly string _connectionString;
    private readonly ILoggerService _logger;
    private readonly SidGenerator _sids;
    private readonly SemaphoreSlim _writeGate = new(1, 1);
    private readonly SemaphoreSlim _initGate = new(1, 1);
    private readonly ISyncChangeHints? _hints;

    // Filled by the write in progress and passed on once it commits; guarded by _writeGate.
    private readonly List<string> _pendingHints = new();

    private SqliteConnection? _writer;
    private bool _initialized;

    public MindmapStore(ILoggerService logger, string? databasePath = null, SidGenerator? sids = null, ISyncChangeHints? hints = null)
    {
        _logger = logger;
        _hints = hints;
        _sids = sids ?? new SidGenerator();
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
        SqliteConnection? writer = null;
        try
        {
            if (_initialized)
                return;

            writer = new SqliteConnection(_connectionString);
            await writer.OpenAsync(cancellationToken).ConfigureAwait(false);
            await ApplyPragmasAsync(writer, isWriter: true, cancellationToken).ConfigureAwait(false);
            await NewerSchemaException.ThrowIfNewerAsync(writer, null, "MindmapSchemaVersion", MindmapStoreSchema.TargetVersion, cancellationToken).ConfigureAwait(false);

            await using (var cmd = writer.CreateCommand())
            {
                cmd.CommandText = MindmapStoreSchema.CreateSql + LibrarySchema.CreateSql;
                await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
            }

            await EnsureSchemaVersionAsync(writer, cancellationToken).ConfigureAwait(false);
            await BackfillMindmapSidsAsync(writer, cancellationToken).ConfigureAwait(false);
            await SqliteCommands.ExecuteAsync(writer, MindmapStoreSchema.TrashIndexSql, cancellationToken).ConfigureAwait(false);

            _writer = writer;
            _initialized = true;
        }
        catch (Exception ex)
        {
            // A refused or failed open must not keep the file locked.
            if (writer is not null)
                await writer.DisposeAsync().ConfigureAwait(false);
            _logger.Error("Mindmap", "Mindmap store initialization failed.", ex);
            throw;
        }
        finally
        {
            _initGate.Release();
        }
    }

    public async Task<MindmapDocument?> LoadAsync(string id, CancellationToken cancellationToken = default)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await using var connection = new SqliteConnection(_connectionString);
        await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
        await ApplyPragmasAsync(connection, isWriter: false, cancellationToken).ConfigureAwait(false);

        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT Doc FROM Mindmaps WHERE Id = $id AND TrashId IS NULL;";
        cmd.Parameters.AddWithValue("$id", id);

        var json = (string?)await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false);
        if (json is null)
            return null;

        return MindmapDocumentSerializer.Deserialize(json);
    }

    public async Task<IReadOnlyList<MindmapDocumentSummary>> ListAsync(CancellationToken cancellationToken = default)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await using var connection = new SqliteConnection(_connectionString);
        await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
        await ApplyPragmasAsync(connection, isWriter: false, cancellationToken).ConfigureAwait(false);

        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT Id, Title, Revision, ModifiedAt, Sid, FolderId, IsFavorite FROM Mindmaps WHERE TrashId IS NULL ORDER BY ModifiedAt DESC, Id;";

        var results = new List<MindmapDocumentSummary>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            var id = reader.IsDBNull(0) ? null : reader.GetString(0);
            if (id is null)
                continue;

            results.Add(new MindmapDocumentSummary
            {
                Id = id,
                Title = reader.IsDBNull(1) ? string.Empty : reader.GetString(1),
                Revision = reader.IsDBNull(2) ? 0 : reader.GetInt64(2),
                ModifiedAt = ReadDate(reader, 3),
                Sid = reader.IsDBNull(4) ? string.Empty : reader.GetString(4),
                FolderId = reader.IsDBNull(5) ? null : reader.GetString(5),
                IsFavorite = !reader.IsDBNull(6) && reader.GetInt64(6) != 0,
            });
        }

        return results;
    }

    public Task<bool> SaveAsync(MindmapDocument document, MindmapSearchDelta searchDelta, CancellationToken cancellationToken = default) =>
        SaveCoreAsync(document, searchDelta, null, cancellationToken);

    public Task<bool> SaveIfUnchangedAsync(MindmapDocument document, MindmapSearchDelta searchDelta, long expectedRevision, CancellationToken cancellationToken = default) =>
        SaveCoreAsync(document, searchDelta, expectedRevision, cancellationToken);

    private Task<bool> SaveCoreAsync(MindmapDocument document, MindmapSearchDelta searchDelta, long? expectedRevision, CancellationToken cancellationToken) =>
        WriteAsync(async (writer, tx) =>
        {
            var sid = await MintSidForInsertAsync(writer, tx, document.Id, cancellationToken).ConfigureAwait(false);

            int applied;
            await using (var upsert = writer.CreateCommand())
            {
                upsert.Transaction = tx;
                // The guard stops a save from writing through the trash and affects zero rows.
                upsert.CommandText = """
                    INSERT INTO Mindmaps (Id, Title, SchemaVersion, Revision, Doc, CreatedAt, ModifiedAt, Sid)
                    VALUES ($id, $title, $schema, $revision, $doc, $created, $modified, $sid)
                    ON CONFLICT(Id) DO UPDATE SET
                        Title = excluded.Title,
                        SchemaVersion = excluded.SchemaVersion,
                        Revision = excluded.Revision,
                        Doc = excluded.Doc,
                        ModifiedAt = excluded.ModifiedAt
                    WHERE Mindmaps.TrashId IS NULL AND ($expected IS NULL OR Mindmaps.Revision = $expected);
                    """;
                upsert.Parameters.AddWithValue("$expected", (object?)expectedRevision ?? DBNull.Value);
                upsert.Parameters.AddWithValue("$id", document.Id);
                upsert.Parameters.AddWithValue("$title", document.Title);
                upsert.Parameters.AddWithValue("$schema", document.SchemaVersion);
                upsert.Parameters.AddWithValue("$revision", document.Revision);
                upsert.Parameters.AddWithValue("$doc", MindmapDocumentSerializer.Serialize(document));
                upsert.Parameters.AddWithValue("$created", document.CreatedAt.ToString(DateFormat, CultureInfo.InvariantCulture));
                upsert.Parameters.AddWithValue("$modified", document.ModifiedAt.ToString(DateFormat, CultureInfo.InvariantCulture));
                upsert.Parameters.AddWithValue("$sid", (object?)sid ?? DBNull.Value);
                applied = await upsert.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
            }

            // Held map rows stay in the mirror for a restore.
            if (applied == 0)
                return false;

            await ApplySearchDeltaAsync(writer, tx, document.Id, searchDelta, cancellationToken).ConfigureAwait(false);
            return true;
        }, cancellationToken);

    public Task DeleteAsync(string id, CancellationToken cancellationToken = default) =>
        WriteAsync(async (writer, tx) =>
        {
            await using var cmd = writer.CreateCommand();
            cmd.Transaction = tx;
            // Live maps only so a direct delete cannot destroy a held map.
            cmd.CommandText = """
                DELETE FROM MindmapSearch WHERE MapId = $id
                    AND EXISTS (SELECT 1 FROM Mindmaps WHERE Id = $id AND TrashId IS NULL);
                DELETE FROM Mindmaps WHERE Id = $id AND TrashId IS NULL;
                """;
            cmd.Parameters.AddWithValue("$id", id);
            await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }, cancellationToken);

    public async Task<IReadOnlyList<MindmapLibraryEntry>> GetLibraryAsync(CancellationToken cancellationToken = default)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await using var connection = new SqliteConnection(_connectionString);
        await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
        await ApplyPragmasAsync(connection, isWriter: false, cancellationToken).ConfigureAwait(false);

        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT Doc, FolderId, LinkedDecksJson, Id, Sid, IsFavorite FROM Mindmaps WHERE TrashId IS NULL;";

        var entries = new List<MindmapLibraryEntry>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            // An unreadable row costs only that map. The library still loads.
            var document = TryReadDocument(reader);
            if (document is null)
                continue;

            entries.Add(new MindmapLibraryEntry
            {
                Document = document,
                FolderId = reader.IsDBNull(1) ? null : reader.GetString(1),
                LinkedDeckIds = reader.IsDBNull(2) ? Array.Empty<string>() : ParseDeckIds(reader.GetString(2)),
                Sid = reader.IsDBNull(4) ? string.Empty : reader.GetString(4),
                IsFavorite = !reader.IsDBNull(5) && reader.GetInt64(5) != 0,
            });
        }

        return entries;
    }

    /// <summary>Null when the row cannot be read. The failure is logged with its id.</summary>
    private MindmapDocument? TryReadDocument(SqliteDataReader reader)
    {
        var id = reader.IsDBNull(3) ? "(no id)" : reader.GetString(3);
        try
        {
            if (reader.IsDBNull(0))
            {
                _logger.Warning("Mindmap", $"Mindmap '{id}' has no stored document and was left out of the library.");
                return null;
            }

            var document = MindmapDocumentSerializer.Deserialize(reader.GetString(0));
            if (document is null)
                _logger.Warning("Mindmap", $"Mindmap '{id}' deserialized to nothing and was left out of the library.");
            return document;
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or NotSupportedException)
        {
            _logger.Warning("Mindmap", $"Mindmap '{id}' could not be read and was left out of the library: {ex.Message}");
            return null;
        }
    }

    public async Task<IReadOnlyList<MindmapFolder>> GetFoldersAsync(CancellationToken cancellationToken = default)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await using var connection = new SqliteConnection(_connectionString);
        await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
        await ApplyPragmasAsync(connection, isWriter: false, cancellationToken).ConfigureAwait(false);

        var live = await LibraryFolderSql.ListLiveAsync(connection, null, cancellationToken).ConfigureAwait(false);
        return live.Select(f => new MindmapFolder(f.Id, f.Name, f.ParentId, f.SortOrder)).ToList();
    }

    /// <exception cref="InvalidOperationException">The save would put a folder inside itself.</exception>
    public async Task SaveFolderAsync(MindmapFolder folder, CancellationToken cancellationToken = default)
    {
        await WriteAsync(async (writer, tx) =>
        {
            var now = DateTimeOffset.UtcNow;
            var written = await LibraryFolderSql.UpsertAsync(
                writer,
                tx,
                new LibraryFolder(folder.Id, folder.ParentId, folder.Name, folder.Order, now, now),
                cancellationToken).ConfigureAwait(false);

            if (written == LibraryFolderWrite.WouldLoop)
                throw new InvalidOperationException($"Folder '{folder.Id}' cannot be moved inside itself.");
        }, cancellationToken).ConfigureAwait(false);
        _hints.TryChanged(NoteFolderSyncAdapter.KindName);
    }

    public Task SetFolderAsync(string mapId, string? folderId, CancellationToken cancellationToken = default) =>
        WriteAsync(async (writer, tx) =>
        {
            await using var cmd = writer.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "UPDATE Mindmaps SET FolderId = $folder WHERE Id = $id AND TrashId IS NULL;";
            cmd.Parameters.AddWithValue("$id", mapId);
            cmd.Parameters.AddWithValue("$folder", (object?)folderId ?? DBNull.Value);
            await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }, cancellationToken);

    public Task SetFavoriteAsync(string mapId, bool isFavorite, CancellationToken cancellationToken = default) =>
        WriteAsync(async (writer, tx) =>
        {
            await using var cmd = writer.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "UPDATE Mindmaps SET IsFavorite = $favorite WHERE Id = $id AND TrashId IS NULL;";
            cmd.Parameters.AddWithValue("$id", mapId);
            cmd.Parameters.AddWithValue("$favorite", isFavorite ? 1 : 0);
            await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }, cancellationToken);

    public async Task<IReadOnlyList<StyleTemplate>> GetStyleTemplatesAsync(CancellationToken cancellationToken = default)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await using var connection = new SqliteConnection(_connectionString);
        await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
        await ApplyPragmasAsync(connection, isWriter: false, cancellationToken).ConfigureAwait(false);

        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT Json FROM MindmapStyleTemplates ORDER BY CreatedAt, Name;";

        var templates = new List<StyleTemplate>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            var template = JsonSerializer.Deserialize<StyleTemplate>(reader.GetString(0), MindmapDocumentSerializer.Options);
            if (template is not null)
                templates.Add(template);
        }

        return templates;
    }

    public Task SaveStyleTemplateAsync(StyleTemplate template, CancellationToken cancellationToken = default) =>
        WriteAsync(async (writer, tx) =>
        {
            await using var cmd = writer.CreateCommand();
            cmd.Transaction = tx;
            // The update path omits CreatedAt so it keeps the first save time.
            cmd.CommandText = """
                INSERT INTO MindmapStyleTemplates (Id, Name, Json, CreatedAt)
                VALUES ($id, $name, $json, $created)
                ON CONFLICT(Id) DO UPDATE SET
                    Name = excluded.Name,
                    Json = excluded.Json;
                """;
            cmd.Parameters.AddWithValue("$id", template.Id);
            cmd.Parameters.AddWithValue("$name", template.Name);
            cmd.Parameters.AddWithValue("$json", JsonSerializer.Serialize(template, MindmapDocumentSerializer.Options));
            cmd.Parameters.AddWithValue("$created", DateTimeOffset.UtcNow.ToString(DateFormat, CultureInfo.InvariantCulture));
            await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }, cancellationToken);

    public Task DeleteStyleTemplateAsync(string id, CancellationToken cancellationToken = default) =>
        WriteAsync(async (writer, tx) =>
        {
            await using var cmd = writer.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "DELETE FROM MindmapStyleTemplates WHERE Id = $id;";
            cmd.Parameters.AddWithValue("$id", id);
            await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }, cancellationToken);

    private static IReadOnlyList<string> ParseDeckIds(string json)
    {
        if (string.IsNullOrWhiteSpace(json))
            return Array.Empty<string>();

        try
        {
            return JsonSerializer.Deserialize<List<string>>(json) ?? (IReadOnlyList<string>)Array.Empty<string>();
        }
        catch (JsonException)
        {
            return Array.Empty<string>();
        }
    }

    private static async Task ApplySearchDeltaAsync(
        SqliteConnection writer, SqliteTransaction tx, string mapId, MindmapSearchDelta delta, CancellationToken cancellationToken)
    {
        if (delta.FullReplace)
        {
            await using var clear = writer.CreateCommand();
            clear.Transaction = tx;
            clear.CommandText = "DELETE FROM MindmapSearch WHERE MapId = $map;";
            clear.Parameters.AddWithValue("$map", mapId);
            await clear.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }
        else if (delta.Removed.Count > 0 || delta.Upserts.Count > 0)
        {
            // Upserted elements are cleared first so each keeps a single row.
            var stale = new List<string>(delta.Removed.Count + delta.Upserts.Count);
            stale.AddRange(delta.Removed);
            foreach (var entry in delta.Upserts)
                stale.Add(entry.ElementId);

            await ClearSearchRowsAsync(writer, tx, mapId, stale, cancellationToken).ConfigureAwait(false);
        }

        if (delta.Upserts.Count == 0)
            return;

        await using var insert = writer.CreateCommand();
        insert.Transaction = tx;
        insert.CommandText = "INSERT INTO MindmapSearch (MapId, ElementId, Text) VALUES ($map, $element, $text);";
        var insMap = insert.Parameters.Add("$map", SqliteType.Text);
        var insElement = insert.Parameters.Add("$element", SqliteType.Text);
        var insText = insert.Parameters.Add("$text", SqliteType.Text);
        insMap.Value = mapId;

        foreach (var entry in delta.Upserts)
        {
            insElement.Value = entry.ElementId;
            insText.Value = entry.Text;
            await insert.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }
    }

    /// <summary>Ids are batched per statement because the unindexed columns make each delete scan the table.</summary>
    private static async Task ClearSearchRowsAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        string mapId,
        IReadOnlyList<string> elementIds,
        CancellationToken cancellationToken)
    {
        // Keeps each statement under SQLite's parameter limit.
        const int ChunkSize = 400;

        for (var start = 0; start < elementIds.Count; start += ChunkSize)
        {
            var count = Math.Min(ChunkSize, elementIds.Count - start);
            var names = new string[count];

            await using var remove = writer.CreateCommand();
            remove.Transaction = tx;
            remove.Parameters.AddWithValue("$map", mapId);
            for (var i = 0; i < count; i++)
            {
                names[i] = $"$e{i}";
                remove.Parameters.AddWithValue(names[i], elementIds[start + i]);
            }

            remove.CommandText =
                $"DELETE FROM MindmapSearch WHERE MapId = $map AND ElementId IN ({string.Join(", ", names)});";
            await remove.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }
    }

    private Task WriteAsync(Func<SqliteConnection, SqliteTransaction, Task> write, CancellationToken cancellationToken) =>
        WriteAsync<object?>(async (writer, tx) =>
        {
            await write(writer, tx).ConfigureAwait(false);
            return null;
        }, cancellationToken);

    /// <summary>The trash writes through here so taking a map and its content is one commit.</summary>
    private async Task<T> WriteAsync<T>(Func<SqliteConnection, SqliteTransaction, Task<T>> write, CancellationToken cancellationToken)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await _writeGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            var writer = _writer ?? throw new InvalidOperationException("Mindmap store writer connection is not available.");
            await using var tx = (SqliteTransaction)await writer.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
            try
            {
                var result = await write(writer, tx).ConfigureAwait(false);
                await tx.CommitAsync(cancellationToken).ConfigureAwait(false);
                foreach (var mapId in _pendingHints)
                    _hints.TryChanged(MindmapSyncAdapter.KindName, mapId);
                return result;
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
    }

    private void HintMaps(IEnumerable<string> mapIds)
    {
        if (_hints is not null)
            _pendingHints.AddRange(mapIds);
    }

    private async Task<T> ReadAsync<T>(Func<SqliteConnection, Task<T>> read, CancellationToken cancellationToken)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await using var connection = new SqliteConnection(_connectionString);
        await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
        await ApplyPragmasAsync(connection, isWriter: false, cancellationToken).ConfigureAwait(false);
        return await read(connection).ConfigureAwait(false);
    }

    private static async Task ApplyPragmasAsync(SqliteConnection connection, bool isWriter, CancellationToken cancellationToken)
    {
        await using var cmd = connection.CreateCommand();
        // foreign_keys is per connection so every connection must set it.
        cmd.CommandText = isWriter
            ? "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;"
            : "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;";
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    private static async Task EnsureSchemaVersionAsync(SqliteConnection writer, CancellationToken cancellationToken)
    {
        await using var check = writer.CreateCommand();
        check.CommandText = "SELECT MAX(Version) FROM MindmapSchemaVersion;";
        var current = await check.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false);
        var version = current is null || current == DBNull.Value ? 0 : Convert.ToInt32(current);
        if (version >= MindmapStoreSchema.TargetVersion)
            return;

        if (!await SqliteCommands.ColumnExistsAsync(writer, null, "Mindmaps", "FolderId", cancellationToken).ConfigureAwait(false))
            await SqliteCommands.ExecuteAsync(writer, MindmapStoreSchema.AddFolderIdColumnSql, cancellationToken).ConfigureAwait(false);
        if (!await SqliteCommands.ColumnExistsAsync(writer, null, "Mindmaps", "LinkedDecksJson", cancellationToken).ConfigureAwait(false))
            await SqliteCommands.ExecuteAsync(writer, MindmapStoreSchema.AddLinkedDecksColumnSql, cancellationToken).ConfigureAwait(false);

        // Existing rows get NULL. NULL means live.
        if (!await SqliteCommands.ColumnExistsAsync(writer, null, "Mindmaps", "TrashId", cancellationToken).ConfigureAwait(false))
            await SqliteCommands.ExecuteAsync(writer, MindmapStoreSchema.AddMapTrashIdColumnSql, cancellationToken).ConfigureAwait(false);

        // Existing rows get NULL until the backfill mints their sids.
        if (!await SqliteCommands.ColumnExistsAsync(writer, null, "Mindmaps", "Sid", cancellationToken).ConfigureAwait(false))
            await SqliteCommands.ExecuteAsync(writer, MindmapStoreSchema.AddMapSidColumnSql, cancellationToken).ConfigureAwait(false);
        await SqliteCommands.ExecuteAsync(writer, MindmapStoreSchema.MapSidIndexSql, cancellationToken).ConfigureAwait(false);

        await SqliteCommands.AddColumnOnceAsync(writer, "Mindmaps", "IsFavorite", MindmapStoreSchema.AddFavoriteColumnSql, cancellationToken).ConfigureAwait(false);

        // v7 → v8: the passthrough column on maps. Existing rows get NULL, meaning nothing to carry.
        await SqliteCommands.AddColumnOnceAsync(writer, "Mindmaps", "ExtraJson", MindmapStoreSchema.AddMapExtraJsonColumnSql, cancellationToken).ConfigureAwait(false);

        await using var insert = writer.CreateCommand();
        insert.CommandText = "INSERT OR IGNORE INTO MindmapSchemaVersion (Version, AppliedAt) VALUES ($v, $at);";
        insert.Parameters.AddWithValue("$v", MindmapStoreSchema.TargetVersion);
        insert.Parameters.AddWithValue("$at", DateTimeOffset.UtcNow.ToString(DateFormat, CultureInfo.InvariantCulture));
        await insert.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Unparseable values read as DateTime.MinValue so they sort to the bottom.</summary>
    private static DateTime ReadDate(SqliteDataReader reader, int ordinal)
    {
        if (reader.IsDBNull(ordinal))
            return DateTime.MinValue;

        return DateTime.TryParse(
            reader.GetString(ordinal),
            CultureInfo.InvariantCulture,
            DateTimeStyles.RoundtripKind,
            out var parsed)
            ? parsed
            : DateTime.MinValue;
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
