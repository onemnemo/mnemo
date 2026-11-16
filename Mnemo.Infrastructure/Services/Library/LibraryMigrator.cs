using System.Globalization;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;

namespace Mnemo.Infrastructure.Services.Library;

/// <inheritdoc />
public sealed class LibraryMigrator : ILibraryMigrator
{
    private const string NoteFolderIndexKey = "note_folders_index";
    private const string NoteFolderTrashKey = "note_folders_trash";
    private const int ProfileVersionAfterMigration = 2;
    private const int FlashcardDecksVersion = 14;
    private const string RebuiltDecks = "FlashcardDecks_rebuilt";

    private readonly ILoggerService _logger;
    private readonly string _databasePath;
    private readonly TimeProvider _time;
    private readonly SemaphoreSlim _gate = new(1, 1);

    /// <param name="logger">Where progress and failures are reported.</param>
    /// <param name="databasePath">Optional absolute DB path (tests). Defaults to app user data <c>mnemo.db</c>.</param>
    /// <param name="time">Clock the migration stamps from.</param>
    public LibraryMigrator(ILoggerService logger, string? databasePath = null, TimeProvider? time = null)
    {
        _logger = logger;
        _databasePath = databasePath ?? MnemoAppPaths.GetLocalUserDataFile("mnemo.db");
        _time = time ?? TimeProvider.System;
    }

    public bool IsReady { get; private set; }

    public string? FailureMessage { get; private set; }

    public string? SnapshotPath { get; private set; }

    /// <summary>Runs inside the transaction just before it commits. A test throws from it to prove the rollback.</summary>
    internal Func<SqliteConnection, SqliteTransaction, CancellationToken, Task>? BeforeCommit { get; set; }

    public async Task MigrateAsync(CancellationToken cancellationToken = default)
    {
        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            if (IsReady)
                return;

            try
            {
                await RunAsync(cancellationToken).ConfigureAwait(false);
                IsReady = true;
                FailureMessage = null;
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (Exception ex)
            {
                FailureMessage = SnapshotPath is null
                    ? ex.Message
                    : $"{ex.Message} The database was copied to {SnapshotPath} before the attempt.";
                _logger.Error("Library", "Moving folders into the shared tree failed. The old layout is unchanged.", ex);
            }
        }
        finally
        {
            _gate.Release();
        }
    }

    private async Task RunAsync(CancellationToken ct)
    {
        await using var conn = new SqliteConnection($"Data Source={_databasePath};Pooling=False");
        await conn.OpenAsync(ct).ConfigureAwait(false);
        await ExecuteAsync(conn, null, "PRAGMA busy_timeout=5000;", ct).ConfigureAwait(false);
        await ExecuteAsync(conn, null, LibrarySchema.CreateSql, ct).ConfigureAwait(false);

        if (await ScalarAsync(conn, null, "SELECT 1 FROM LibrarySchemaVersion WHERE Version >= 1 LIMIT 1;", ct).ConfigureAwait(false) is not null)
            return;

        var decksHaveFolderKey = await LibraryFolderSql.TableExistsAsync(conn, null, "FlashcardDecks", ct).ConfigureAwait(false)
            && await ScalarAsync(
                conn,
                null,
                "SELECT 1 FROM pragma_foreign_key_list('FlashcardDecks') WHERE \"table\" = 'FlashcardFolders' LIMIT 1;",
                ct).ConfigureAwait(false) is not null;
        var hasNoteFolders = await LibraryFolderSql.TableExistsAsync(conn, null, "Storage", ct).ConfigureAwait(false)
            && await ScalarAsync(
                conn,
                null,
                "SELECT 1 FROM Storage WHERE Key = 'note_folders_index' OR Key LIKE 'note\\_folder\\_%' ESCAPE '\\' LIMIT 1;",
                ct).ConfigureAwait(false) is not null;
        var hasDeckFolders = await LibraryFolderSql.TableExistsAsync(conn, null, "FlashcardFolders", ct).ConfigureAwait(false);
        var hasMapFolders = await LibraryFolderSql.TableExistsAsync(conn, null, "MindmapFolders", ct).ConfigureAwait(false);

        if (decksHaveFolderKey || hasNoteFolders || hasDeckFolders || hasMapFolders)
            SnapshotPath = await SnapshotAsync(conn, ct).ConfigureAwait(false);

        // foreign_keys cannot change inside a transaction, so it is set first. With it off the decks
        // rebuild does not cascade into the cards.
        await ExecuteAsync(conn, null, "PRAGMA foreign_keys = OFF;", ct).ConfigureAwait(false);
        await using var tx = (SqliteTransaction)await conn.BeginTransactionAsync(ct).ConfigureAwait(false);
        try
        {
            if (decksHaveFolderKey)
                await RebuildDecksAsync(conn, tx, ct).ConfigureAwait(false);

            var now = _time.GetUtcNow();
            var old = new List<OldFolder>();
            if (hasNoteFolders)
                old.AddRange(await ReadNoteFoldersAsync(conn, tx, ct).ConfigureAwait(false));
            if (hasDeckFolders)
                old.AddRange(await ReadTableFoldersAsync(conn, tx, "FlashcardFolders", LibraryFolderSource.Decks, ct).ConfigureAwait(false));
            if (hasMapFolders)
                old.AddRange(await ReadTableFoldersAsync(conn, tx, "MindmapFolders", LibraryFolderSource.Maps, ct).ConfigureAwait(false));

            var plan = LibraryFolderPlanner.Plan(old);
            await InsertFoldersAsync(conn, tx, plan, now, ct).ConfigureAwait(false);
            await RepointItemsAsync(conn, tx, plan.Remap, ct).ConfigureAwait(false);
            await RewriteLedgerAsync(conn, tx, ct).ConfigureAwait(false);
            await DeleteOldStorageAsync(conn, tx, ct).ConfigureAwait(false);
            await StampAsync(conn, tx, now, ct).ConfigureAwait(false);

            if (BeforeCommit is { } hook)
                await hook(conn, tx, ct).ConfigureAwait(false);

            await tx.CommitAsync(ct).ConfigureAwait(false);
            _logger.Info(
                "Library",
                $"Moved {plan.Folders.Count} folder(s) into the shared tree. Merged {plan.Merged}, gave {plan.Remap.Count - plan.Merged} a new id and cut {plan.CyclesCut} loop(s).");
        }
        catch
        {
            await tx.RollbackAsync(CancellationToken.None).ConfigureAwait(false);
            throw;
        }
    }

    /// <summary>
    /// Rebuilds the decks table without its foreign key to the old folder table, in the order SQLite
    /// documents for changing a table: create, copy, drop, rename, recreate indexes. Fails the migration
    /// if the rebuild leaves the cards with a reference to a deck that is gone.
    /// </summary>
    private static async Task RebuildDecksAsync(SqliteConnection conn, SqliteTransaction tx, CancellationToken ct)
    {
        var before = await CountViolationsAsync(conn, tx, ct).ConfigureAwait(false);

        var create = FlashcardStoreSchema.DecksTableSql
            .Replace("CREATE TABLE IF NOT EXISTS FlashcardDecks", $"CREATE TABLE {RebuiltDecks}", StringComparison.Ordinal);
        await ExecuteAsync(conn, tx, $"DROP TABLE IF EXISTS {RebuiltDecks};", ct).ConfigureAwait(false);
        await ExecuteAsync(conn, tx, create, ct).ConfigureAwait(false);

        var oldColumns = await ColumnsAsync(conn, tx, "FlashcardDecks", ct).ConfigureAwait(false);
        var newColumns = await ColumnsAsync(conn, tx, RebuiltDecks, ct).ConfigureAwait(false);
        var unknown = oldColumns.Where(c => !newColumns.Contains(c)).ToList();
        if (unknown.Count > 0)
            throw new InvalidOperationException(
                $"The decks table has columns this version does not know ({string.Join(", ", unknown)}). Nothing was changed.");

        var indexes = new List<string>();
        await using (var find = conn.CreateCommand())
        {
            find.Transaction = tx;
            find.CommandText = "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'FlashcardDecks' AND sql IS NOT NULL;";
            await using var reader = await find.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
                indexes.Add(reader.GetString(0));
        }

        var list = string.Join(", ", oldColumns);
        await ExecuteAsync(conn, tx, $"INSERT INTO {RebuiltDecks} ({list}) SELECT {list} FROM FlashcardDecks;", ct).ConfigureAwait(false);
        await ExecuteAsync(conn, tx, "DROP TABLE FlashcardDecks;", ct).ConfigureAwait(false);
        await ExecuteAsync(conn, tx, $"ALTER TABLE {RebuiltDecks} RENAME TO FlashcardDecks;", ct).ConfigureAwait(false);
        foreach (var index in indexes)
            await ExecuteAsync(conn, tx, index, ct).ConfigureAwait(false);
        await ExecuteAsync(
            conn,
            tx,
            "CREATE INDEX IF NOT EXISTS IX_Decks_Trash ON FlashcardDecks(TrashId) WHERE TrashId IS NOT NULL;"
            + "CREATE INDEX IF NOT EXISTS IX_Decks_Live ON FlashcardDecks(TrashId, SortOrder, Name);",
            ct).ConfigureAwait(false);

        if (await CountViolationsAsync(conn, tx, ct).ConfigureAwait(false) > before)
            throw new InvalidOperationException("Rebuilding the decks table left rows pointing at missing rows.");
    }

    private static async Task<int> CountViolationsAsync(SqliteConnection conn, SqliteTransaction tx, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "PRAGMA foreign_key_check;";
        var count = 0;
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
            count++;
        return count;
    }

    private static async Task<HashSet<string>> ColumnsAsync(SqliteConnection conn, SqliteTransaction? tx, string table, CancellationToken ct)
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

    /// <summary>Note folders are listed by their index only. A row outside it is invisible today and stays out.</summary>
    private async Task<List<OldFolder>> ReadNoteFoldersAsync(SqliteConnection conn, SqliteTransaction tx, CancellationToken ct)
    {
        var folders = new List<OldFolder>();
        var ids = await ReadJsonAsync<List<string>>(conn, tx, NoteFolderIndexKey, ct).ConfigureAwait(false) ?? [];
        var held = await ReadJsonAsync<Dictionary<string, string>>(conn, tx, NoteFolderTrashKey, ct).ConfigureAwait(false) ?? [];

        foreach (var id in ids.Distinct(StringComparer.Ordinal))
        {
            NoteFolder? folder;
            try
            {
                folder = await ReadJsonAsync<NoteFolder>(conn, tx, $"note_folder_{id}", ct).ConfigureAwait(false);
            }
            catch (JsonException ex)
            {
                // Leaving it out would orphan the notes it holds, so the move stops until it is looked at.
                throw new InvalidOperationException($"The note folder {id} could not be read ({ex.Message}). Nothing was changed.", ex);
            }

            if (folder is null)
                continue;

            folders.Add(new OldFolder(
                id,
                string.IsNullOrEmpty(folder.ParentId) ? null : folder.ParentId,
                folder.Name ?? string.Empty,
                folder.Order,
                LibraryFolderSource.Notes,
                held.TryGetValue(id, out var entry) ? entry : null,
                null,
                null));
        }

        return folders;
    }

    private static async Task<List<OldFolder>> ReadTableFoldersAsync(
        SqliteConnection conn, SqliteTransaction tx, string table, LibraryFolderSource source, CancellationToken ct)
    {
        var columns = await ColumnsAsync(conn, tx, table, ct).ConfigureAwait(false);
        var trash = columns.Contains("TrashId") ? "TrashId" : "NULL";
        var created = columns.Contains("CreatedAt") ? "CreatedAt" : "NULL";
        var updated = columns.Contains("UpdatedAt") ? "UpdatedAt" : "NULL";

        var folders = new List<OldFolder>();
        await using var cmd = conn.CreateCommand();
        if (tx is not null)
            cmd.Transaction = tx;
        cmd.CommandText = $"SELECT Id, ParentId, Name, SortOrder, {trash}, {created}, {updated} FROM {table} ORDER BY SortOrder, Name;";
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
        {
            folders.Add(new OldFolder(
                reader.GetString(0),
                reader.IsDBNull(1) ? null : reader.GetString(1),
                reader.IsDBNull(2) ? string.Empty : reader.GetString(2),
                reader.IsDBNull(3) ? 0 : reader.GetInt32(3),
                source,
                reader.IsDBNull(4) ? null : reader.GetString(4),
                ReadTimestamp(reader, 5),
                ReadTimestamp(reader, 6)));
        }

        return folders;
    }

    private static DateTimeOffset? ReadTimestamp(SqliteDataReader reader, int ordinal) =>
        !reader.IsDBNull(ordinal)
        && DateTimeOffset.TryParse(reader.GetString(ordinal), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var parsed)
            ? parsed
            : null;

    private static async Task InsertFoldersAsync(
        SqliteConnection conn, SqliteTransaction tx, LibraryFolderPlan plan, DateTimeOffset now, CancellationToken ct)
    {
        foreach (var folder in plan.Folders)
        {
            await using var cmd = conn.CreateCommand();
            if (tx is not null)
                cmd.Transaction = tx;
            cmd.CommandText = """
                INSERT INTO LibraryFolders (Id, ParentId, Name, SortOrder, CreatedAt, UpdatedAt, TrashId)
                VALUES ($id, $parent, $name, $sort, $created, $updated, $trash);
                """;
            cmd.Parameters.AddWithValue("$id", folder.Id);
            cmd.Parameters.AddWithValue("$parent", (object?)folder.ParentId ?? DBNull.Value);
            cmd.Parameters.AddWithValue("$name", folder.Name);
            cmd.Parameters.AddWithValue("$sort", folder.SortOrder);
            cmd.Parameters.AddWithValue("$created", LibraryFolderSql.Timestamp(folder.CreatedAt ?? now));
            cmd.Parameters.AddWithValue("$updated", LibraryFolderSql.Timestamp(folder.UpdatedAt ?? now));
            cmd.Parameters.AddWithValue("$trash", (object?)folder.TrashId ?? DBNull.Value);
            await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
        }
    }

    /// <summary>
    /// Points every item, held ones included, at the folder that replaced a merged-away one or that
    /// got a new id. The ids are read per module because two modules may have used the same id for
    /// different folders. The table stays until the ledger is rewritten.
    /// </summary>
    private static async Task RepointItemsAsync(
        SqliteConnection conn,
        SqliteTransaction tx,
        IReadOnlyDictionary<(LibraryFolderSource Source, string OldId), string> remap,
        CancellationToken ct)
    {
        await ExecuteAsync(
            conn,
            tx,
            "CREATE TEMP TABLE IF NOT EXISTS LibraryFolderRedirect (Source INTEGER NOT NULL, OldId TEXT NOT NULL, NewId TEXT NOT NULL, PRIMARY KEY (Source, OldId));"
            + "DELETE FROM LibraryFolderRedirect;",
            ct).ConfigureAwait(false);

        foreach (var ((source, oldId), newId) in remap)
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "INSERT INTO LibraryFolderRedirect (Source, OldId, NewId) VALUES ($source, $old, $new);";
            cmd.Parameters.AddWithValue("$source", (int)source);
            cmd.Parameters.AddWithValue("$old", oldId);
            cmd.Parameters.AddWithValue("$new", newId);
            await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
        }

        if (remap.Count == 0)
            return;

        if (await LibraryFolderSql.TableExistsAsync(conn, tx, "FlashcardDecks", ct).ConfigureAwait(false))
            await RepointTableAsync(conn, tx, "FlashcardDecks", LibraryFolderSource.Decks, ct).ConfigureAwait(false);

        if (await LibraryFolderSql.TableExistsAsync(conn, tx, "Mindmaps", ct).ConfigureAwait(false))
            await RepointTableAsync(conn, tx, "Mindmaps", LibraryFolderSource.Maps, ct).ConfigureAwait(false);

        if (await LibraryFolderSql.TableExistsAsync(conn, tx, "Storage", ct).ConfigureAwait(false))
        {
            // Notes are JSON rows, and older rows may carry the property in either case.
            foreach (var property in new[] { "FolderId", "folderId" })
            {
                await ExecuteAsync(
                    conn,
                    tx,
                    $"""
                    UPDATE Storage SET Value = json_set(Value, '$.{property}',
                        (SELECT NewId FROM LibraryFolderRedirect WHERE Source = {(int)LibraryFolderSource.Notes} AND OldId = json_extract(Value, '$.{property}')))
                    WHERE Key LIKE 'note\_%' ESCAPE '\'
                      AND Key NOT LIKE 'note\_folder\_%' ESCAPE '\'
                      AND (CASE WHEN json_valid(Value) THEN json_extract(Value, '$.{property}') END)
                          IN (SELECT OldId FROM LibraryFolderRedirect WHERE Source = {(int)LibraryFolderSource.Notes});
                    """,
                    ct).ConfigureAwait(false);
            }
        }
    }

    private static Task RepointTableAsync(SqliteConnection conn, SqliteTransaction tx, string table, LibraryFolderSource source, CancellationToken ct) =>
        ExecuteAsync(
            conn,
            tx,
            $"UPDATE {table} SET FolderId = (SELECT NewId FROM LibraryFolderRedirect WHERE Source = {(int)source} AND OldId = {table}.FolderId)"
            + $" WHERE FolderId IN (SELECT OldId FROM LibraryFolderRedirect WHERE Source = {(int)source});",
            ct);

    /// <summary>
    /// Files the three old folder kinds under the one new kind. A folder that got a new id keeps its
    /// entry, which now points at the new id. The marks the items carry are entry ids and stay valid.
    /// </summary>
    private static async Task RewriteLedgerAsync(SqliteConnection conn, SqliteTransaction tx, CancellationToken ct)
    {
        if (await LibraryFolderSql.TableExistsAsync(conn, tx, "TrashEntries", ct).ConfigureAwait(false))
        {
            var kinds = new[]
            {
                ("note-folder", LibraryFolderSource.Notes),
                ("deck-folder", LibraryFolderSource.Decks),
                ("mindmap-folder", LibraryFolderSource.Maps),
            };
            foreach (var (kind, source) in kinds)
            {
                await ExecuteAsync(
                    conn,
                    tx,
                    $"UPDATE TrashEntries SET Kind = '{LibraryFolderTrashSource.TrashKind}', "
                    + $"ItemId = COALESCE((SELECT NewId FROM LibraryFolderRedirect WHERE Source = {(int)source} AND OldId = TrashEntries.ItemId), ItemId) "
                    + $"WHERE Kind = '{kind}';",
                    ct).ConfigureAwait(false);
            }
        }

        await ExecuteAsync(conn, tx, "DROP TABLE LibraryFolderRedirect;", ct).ConfigureAwait(false);
    }

    private static async Task DeleteOldStorageAsync(SqliteConnection conn, SqliteTransaction tx, CancellationToken ct)
    {
        if (await LibraryFolderSql.TableExistsAsync(conn, tx, "Storage", ct).ConfigureAwait(false))
        {
            await ExecuteAsync(
                conn,
                tx,
                "DELETE FROM Storage WHERE Key IN ('note_folders_index', 'note_folders_trash') OR Key LIKE 'note\\_folder\\_%' ESCAPE '\\';",
                ct).ConfigureAwait(false);
        }

        await ExecuteAsync(conn, tx, "DROP TABLE IF EXISTS FlashcardFolders; DROP TABLE IF EXISTS MindmapFolders;", ct).ConfigureAwait(false);
    }

    /// <summary>
    /// Writes the markers last, in the same transaction as the move. The profile version is written
    /// here rather than when the database is first opened, so a build that predates the shared tree
    /// refuses a migrated profile instead of showing every item at the root.
    /// </summary>
    private async Task StampAsync(SqliteConnection conn, SqliteTransaction tx, DateTimeOffset now, CancellationToken ct)
    {
        await ExecuteAsync(conn, tx, $"INSERT OR IGNORE INTO LibrarySchemaVersion (Version) VALUES ({LibrarySchema.Version});", ct).ConfigureAwait(false);

        if (await LibraryFolderSql.TableExistsAsync(conn, tx, "FlashcardSchemaVersion", ct).ConfigureAwait(false)
            && await ScalarAsync(conn, tx, "SELECT 1 FROM FlashcardSchemaVersion WHERE Version >= 13 LIMIT 1;", ct).ConfigureAwait(false) is not null)
        {
            await using var cmd = conn.CreateCommand();
            if (tx is not null)
                cmd.Transaction = tx;
            cmd.CommandText = $"INSERT OR IGNORE INTO FlashcardSchemaVersion (Version, AppliedAt) VALUES ({FlashcardDecksVersion}, $at);";
            cmd.Parameters.AddWithValue("$at", LibraryFolderSql.Timestamp(now));
            await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
        }

        await using var version = conn.CreateCommand();
        version.Transaction = tx;
        version.CommandText =
            "CREATE TABLE IF NOT EXISTS DbVersion (Version INTEGER PRIMARY KEY, AppliedAt TEXT);"
            + $"INSERT OR IGNORE INTO DbVersion (Version, AppliedAt) VALUES ({ProfileVersionAfterMigration}, $at);";
        version.Parameters.AddWithValue("$at", now.UtcDateTime.ToString("O", CultureInfo.InvariantCulture));
        await version.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }

    /// <summary>
    /// A consistent copy of the database, written without stopping other connections. A copy that is
    /// newer than the database file is reused, so a launch that fails again does not write another.
    /// Older copies are removed once a new one exists.
    /// </summary>
    private async Task<string> SnapshotAsync(SqliteConnection conn, CancellationToken ct)
    {
        var directory = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(_databasePath)) ?? ".", "backups");
        Directory.CreateDirectory(directory);
        var existing = new DirectoryInfo(directory).GetFiles("mnemo-pre-library-*.db")
            .OrderByDescending(f => f.LastWriteTimeUtc)
            .ToList();

        var changed = new[] { _databasePath, _databasePath + "-wal" }
            .Where(File.Exists)
            .Max(f => File.GetLastWriteTimeUtc(f));
        if (existing.Count > 0 && existing[0].LastWriteTimeUtc >= changed)
        {
            _logger.Info("Library", $"Kept the earlier backup at {existing[0].FullName}. The database has not changed since.");
            return existing[0].FullName;
        }

        var path = Path.Combine(directory, $"mnemo-pre-library-{_time.GetUtcNow():yyyyMMdd-HHmmss}.db");
        if (File.Exists(path))
            File.Delete(path);

        await using var cmd = conn.CreateCommand();
        cmd.CommandText = "VACUUM INTO $path";
        cmd.Parameters.AddWithValue("$path", path);
        await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);

        foreach (var old in existing.Where(f => !string.Equals(f.FullName, path, StringComparison.OrdinalIgnoreCase)))
        {
            try
            {
                old.Delete();
            }
            catch (IOException)
            {
            }
        }

        _logger.Info("Library", $"Backed the database up to {path} before moving folders.");
        return path;
    }

    private static async Task<T?> ReadJsonAsync<T>(SqliteConnection conn, SqliteTransaction tx, string key, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        if (tx is not null)
            cmd.Transaction = tx;
        cmd.CommandText = "SELECT Value FROM Storage WHERE Key = $key;";
        cmd.Parameters.AddWithValue("$key", key);
        return await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false) is string value
            ? JsonSerializer.Deserialize<T>(value)
            : default;
    }

    private static async Task ExecuteAsync(SqliteConnection conn, SqliteTransaction? tx, string sql, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        if (tx is not null)
            cmd.Transaction = tx;
        cmd.CommandText = sql;
        await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }

    private static async Task<object?> ScalarAsync(SqliteConnection conn, SqliteTransaction? tx, string sql, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        if (tx is not null)
            cmd.Transaction = tx;
        cmd.CommandText = sql;
        return await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false);
    }
}
