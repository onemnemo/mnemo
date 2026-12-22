using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Export;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Databases.Persistence;

/// <summary>
/// SQLite-backed <see cref="IDatabaseStore"/>. It has no connection of its own: writes run on the
/// note store's writer through <see cref="NoteCommitStore.WriteSharedAsync{T}"/>, so a database and the
/// notes it makes share one gate and one transaction, and reads open short-lived connections.
/// </summary>
public sealed partial class DatabaseStore : IDatabaseStore
{
    private readonly NoteCommitStore _notes;
    private readonly ILoggerService _logger;
    private readonly TimeProvider _time;
    private readonly IChangeOriginAccessor? _origin;
    private readonly SemaphoreSlim _initGate = new(1, 1);
    private volatile bool _initialized;

    /// <param name="notes">The note store whose writer and gate every write here uses.</param>
    /// <param name="time">Clock the stamps come from. Defaults to the system clock.</param>
    /// <param name="origin">Names the writer behind each <see cref="Committed"/> notice. Optional.</param>
    public DatabaseStore(NoteCommitStore notes, ILoggerService logger, TimeProvider? time = null, IChangeOriginAccessor? origin = null)
    {
        _notes = notes;
        _logger = logger;
        _time = time ?? TimeProvider.System;
        _origin = origin;
    }

    /// <inheritdoc />
    public event EventHandler<DatabaseCommit>? Committed;

    /// <summary>Raises <see cref="Committed"/> for a database, or for any of them when it is null, with the current writer. A failing handler is logged and never fails the write.</summary>
    private void RaiseCommitted(string? databaseId)
    {
        try
        {
            Committed?.Invoke(this, new DatabaseCommit(databaseId, _origin?.Current));
        }
        catch (Exception ex)
        {
            _logger.Error("Databases", "A database commit handler failed.", ex);
        }
    }

    /// <inheritdoc />
    public async Task InitializeAsync(CancellationToken cancellationToken = default)
    {
        if (_initialized)
            return;

        await _initGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            if (_initialized)
                return;

            await _notes.WriteSharedAsync(async write =>
            {
                await NewerSchemaException.ThrowIfNewerAsync(write.Connection, write.Transaction, "DatabaseSchemaVersion", DatabaseStoreSchema.TargetVersion, write.CancellationToken).ConfigureAwait(false);
                await SqliteCommands.ExecuteAsync(write.Connection, write.Transaction, DatabaseStoreSchema.CreateSql, write.CancellationToken).ConfigureAwait(false);
                await EnsureSchemaVersionAsync(write).ConfigureAwait(false);
                return true;
            }, cancellationToken).ConfigureAwait(false);

            // Only now do the tables exist, so only now may a note write start telling them about notes.
            _notes.AttachParticipant(new DatabaseNoteParticipant());
            _initialized = true;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.Error("Databases", "Database store initialization failed.", ex);
            throw;
        }
        finally
        {
            _initGate.Release();
        }
    }

    /// <summary>Brings the tables to <see cref="DatabaseStoreSchema.TargetVersion"/>.</summary>
    private async Task EnsureSchemaVersionAsync(NoteCommitStore.SharedWrite write)
    {
        var ct = write.CancellationToken;
        var current = await SqliteCommands.ScalarAsync(write.Connection, write.Transaction, "SELECT MAX(Version) FROM DatabaseSchemaVersion;", ct).ConfigureAwait(false);
        var version = current is null || current == DBNull.Value ? 0 : Convert.ToInt32(current);
        if (version >= DatabaseStoreSchema.TargetVersion)
            return;

        foreach (var (table, column, definition) in DatabaseStoreSchema.AddedColumns)
        {
            if (await SqliteCommands.ColumnExistsAsync(write.Connection, write.Transaction, table, column, ct).ConfigureAwait(false))
                continue;

            // Names come from a constant in this assembly, never from a caller.
            await SqliteCommands.ExecuteAsync(write.Connection, write.Transaction, $"ALTER TABLE {table} ADD COLUMN {column} {definition};", ct).ConfigureAwait(false);
        }

        await using var insert = write.Connection.CreateCommand();
        insert.Transaction = write.Transaction;
        insert.CommandText = "INSERT OR IGNORE INTO DatabaseSchemaVersion (Version, AppliedAt) VALUES ($v, $at);";
        insert.Parameters.AddWithValue("$v", DatabaseStoreSchema.TargetVersion);
        insert.Parameters.AddWithValue("$at", DatabaseSqlMap.Ts(_time.GetUtcNow()));
        await insert.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }

    // ---- Reads -----------------------------------------------------------------------------------

    /// <inheritdoc />
    public async Task<DatabaseRecord?> GetAsync(string id, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(id);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var stored = await _notes.ReadSharedAsync((conn, ct) => ReadDatabaseAsync(conn, null, id, ct), cancellationToken).ConfigureAwait(false);
        return stored?.Record;
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<DatabaseRecord>> ListByHostAsync(string hostNoteId, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(hostNoteId);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        return await _notes.ReadSharedAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = $"SELECT {DatabaseSqlMap.DatabaseColumns} FROM Databases WHERE HostNoteId = $host ORDER BY Id";
            cmd.Parameters.AddWithValue("$host", hostNoteId);
            var records = new List<DatabaseRecord>();
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
                records.Add(DatabaseSqlMap.ReadDatabase(reader).Record);
            return (IReadOnlyList<DatabaseRecord>)records;
        }, cancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<DatabaseRow>> ListRowsAsync(string databaseId, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(databaseId);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var held = await _notes.HeldNoteIdsAsync(cancellationToken).ConfigureAwait(false);
        return await _notes.ReadSharedAsync(async (conn, ct) =>
        {
            // One deferred transaction, so a row is never read without the entry written with it.
            ct.ThrowIfCancellationRequested();
            await using var tx = conn.BeginTransaction(deferred: true);
            var orders = await ReadOrdersAsync(conn, tx, databaseId, null, ct).ConfigureAwait(false);
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = $"SELECT {DatabaseSqlMap.RowColumns} FROM DatabaseRows WHERE DatabaseId = $db AND CreatedAt IS NOT NULL ORDER BY SortKey, NoteId";
            cmd.Parameters.AddWithValue("$db", databaseId);
            var rows = new List<DatabaseRow>();
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
            {
                var row = DatabaseSqlMap.ReadRow(reader).Row;
                if (!held.ContainsKey(row.NoteId))
                    rows.Add(WithOrders(row, orders));
            }

            return (IReadOnlyList<DatabaseRow>)rows;
        }, cancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task<FirstRows?> ListFirstRowsAsync(string databaseId, int limit, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(databaseId);
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(limit);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        return await _notes.ReadSharedAsync(async (conn, ct) =>
        {
            ct.ThrowIfCancellationRequested();
            await using var tx = conn.BeginTransaction(deferred: true);
            if (await ReadDatabaseAsync(conn, tx, databaseId, ct).ConfigureAwait(false) is not { } stored)
                return null;

            const string shown = $"r.DatabaseId = $db AND r.CreatedAt IS NOT NULL AND r.NoteId NOT IN ({HeldNoteIdsSql})";
            await using var count = conn.CreateCommand();
            count.Transaction = tx;
            count.CommandText = $"SELECT COUNT(*) FROM DatabaseRows r WHERE {shown}";
            count.Parameters.AddWithValue("$db", databaseId);
            count.Parameters.AddWithValue("$trash", NoteCommitStore.NoteTrashKey);
            var total = Convert.ToInt32(await count.ExecuteScalarAsync(ct).ConfigureAwait(false));

            var rows = new List<DatabaseRow>(Math.Min(limit, total));
            await using (var cmd = conn.CreateCommand())
            {
                cmd.Transaction = tx;
                cmd.CommandText =
                    $"""
                    SELECT {DatabaseSqlMap.RowColumns} FROM DatabaseRows WHERE NoteId IN (
                        SELECT r.NoteId FROM DatabaseRows r
                        LEFT JOIN DatabaseRowOrders o ON o.DatabaseId = r.DatabaseId AND o.NoteId = r.NoteId AND o.ViewId = $view
                        WHERE {shown}
                        ORDER BY COALESCE(o.SortKey, r.SortKey), r.NoteId
                        LIMIT $limit)
                    """;
                cmd.Parameters.AddWithValue("$db", databaseId);
                cmd.Parameters.AddWithValue("$trash", NoteCommitStore.NoteTrashKey);
                cmd.Parameters.AddWithValue("$view", (object?)DatabaseTables.FirstView(stored.Record)?.Id ?? DBNull.Value);
                cmd.Parameters.AddWithValue("$limit", limit);
                await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
                while (await reader.ReadAsync(ct).ConfigureAwait(false))
                    rows.Add(DatabaseSqlMap.ReadRow(reader).Row);
            }

            var orders = await ReadOrdersAsync(conn, tx, databaseId, [.. rows.Select(row => row.NoteId)], ct).ConfigureAwait(false);
            // The outer query gives no order, and this is the same one.
            return new FirstRows(DatabaseTables.InFirstViewOrder(stored.Record, [.. rows.Select(row => WithOrders(row, orders))]), total);
        }, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>The ids the trash holds, with its storage key as <c>$trash</c>. No rows when nothing was ever held.</summary>
    private const string HeldNoteIdsSql = "SELECT key FROM json_each((SELECT Value FROM Storage WHERE Key = $trash)) WHERE key IS NOT NULL";

    /// <inheritdoc />
    public Task<IReadOnlySet<string>> ListHiddenRowIdsAsync(CancellationToken cancellationToken = default) =>
        // No InitializeAsync, so a failed start-up init never puts a write behind a search.
        _notes.ReadSharedAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText =
                $"""
                WITH RECURSIVE hidden(Id) AS (
                    SELECT d.Id FROM Databases d
                    WHERE d.InHostBody = 0
                       OR NOT EXISTS (SELECT 1 FROM Storage s WHERE s.Key = 'note_' || d.HostNoteId)
                       OR d.HostNoteId IN ({HeldNoteIdsSql})
                    -- A database on a row page of a hidden database is hidden with it.
                    UNION
                    SELECT d.Id FROM Databases d JOIN DatabaseRows r ON r.NoteId = d.HostNoteId JOIN hidden h ON h.Id = r.DatabaseId)
                SELECT r.NoteId FROM DatabaseRows r JOIN hidden h ON h.Id = r.DatabaseId
                """;
            cmd.Parameters.AddWithValue("$trash", NoteCommitStore.NoteTrashKey);
            var ids = new HashSet<string>(StringComparer.Ordinal);
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
                ids.Add(reader.GetString(0));
            return (IReadOnlySet<string>)ids;
        }, cancellationToken);

    /// <inheritdoc />
    public async Task<IReadOnlyDictionary<string, string>> ListTrashedRowIdsAsync(CancellationToken cancellationToken = default)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);
        return await _notes.ReadSharedAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText =
                $"""
                WITH RECURSIVE trashed(Id, Page) AS (
                    SELECT d.Id, d.HostNoteId FROM Databases d WHERE d.HostNoteId IN ({HeldNoteIdsSql})
                    UNION
                    SELECT d.Id, t.Page FROM Databases d JOIN DatabaseRows r ON r.NoteId = d.HostNoteId JOIN trashed t ON t.Id = r.DatabaseId)
                SELECT r.NoteId, t.Page FROM DatabaseRows r JOIN trashed t ON t.Id = r.DatabaseId
                """;
            cmd.Parameters.AddWithValue("$trash", NoteCommitStore.NoteTrashKey);
            var rows = new Dictionary<string, string>(StringComparer.Ordinal);
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
                rows.TryAdd(reader.GetString(0), reader.GetString(1));
            return (IReadOnlyDictionary<string, string>)rows;
        }, cancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<DatabaseRecord>> ListAsync(CancellationToken cancellationToken = default)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        return await _notes.ReadSharedAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = $"SELECT {DatabaseSqlMap.DatabaseColumns} FROM Databases ORDER BY Id";
            var records = new List<DatabaseRecord>();
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
                records.Add(DatabaseSqlMap.ReadDatabase(reader).Record);
            return (IReadOnlyList<DatabaseRecord>)records;
        }, cancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public Task<bool> AnyExistAsync(CancellationToken cancellationToken = default) =>
        _notes.ReadSharedAsync(async (conn, ct) =>
        {
            if (!await SqliteCommands.TableExistsAsync(conn, null, "Databases", ct).ConfigureAwait(false))
                return false;

            return Convert.ToInt64(await SqliteCommands.ScalarAsync(conn, null, "SELECT EXISTS(SELECT 1 FROM Databases);", ct).ConfigureAwait(false)) != 0;
        }, cancellationToken);

    /// <inheritdoc />
    public Task<IReadOnlyDictionary<string, string>> ListRowDatabaseIdsAsync(CancellationToken cancellationToken = default) =>
        ReadIdPairsAsync("SELECT NoteId, DatabaseId FROM DatabaseRows", cancellationToken);

    /// <inheritdoc />
    public Task<IReadOnlyDictionary<string, string>> ListPageDatabaseIdsAsync(CancellationToken cancellationToken = default) =>
        // The last one read is kept, so the oldest comes last.
        ReadIdPairsAsync($"SELECT HostNoteId, Id FROM Databases WHERE {IsPage} ORDER BY CreatedAt DESC, Id DESC", cancellationToken);

    private const string IsPage = $"Placement = '{DatabaseNames.PlacementPage}' AND InHostBody = 1";

    private Task<IReadOnlyDictionary<string, string>> ReadIdPairsAsync(string sql, CancellationToken cancellationToken) =>
        // No InitializeAsync, so a failed start-up init never puts a write behind a note list read.
        _notes.ReadSharedAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = sql;
            var map = new Dictionary<string, string>(StringComparer.Ordinal);
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
                map[reader.GetString(0)] = reader.GetString(1);
            return (IReadOnlyDictionary<string, string>)map;
        }, cancellationToken);

    /// <inheritdoc />
    public async Task<DatabaseRow?> GetRowAsync(string noteId, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var stored = await _notes.ReadSharedAsync(async (conn, ct) =>
        {
            ct.ThrowIfCancellationRequested();
            await using var tx = conn.BeginTransaction(deferred: true);
            return await ReadRowAsync(conn, tx, noteId, ct).ConfigureAwait(false);
        }, cancellationToken).ConfigureAwait(false);
        return stored?.Row;
    }

    /// <inheritdoc />
    public async Task<IReadOnlySet<string>> ListMemberRowIdsAsync(string databaseId, IReadOnlyCollection<string> noteIds, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(databaseId);
        ArgumentNullException.ThrowIfNull(noteIds);
        var members = new HashSet<string>(StringComparer.Ordinal);
        if (noteIds.Count == 0)
            return members;

        await InitializeAsync(cancellationToken).ConfigureAwait(false);
        return await _notes.ReadSharedAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT NoteId FROM DatabaseRows WHERE DatabaseId = $db AND NoteId IN (SELECT value FROM json_each($ids))";
            cmd.Parameters.AddWithValue("$db", databaseId);
            cmd.Parameters.AddWithValue("$ids", JsonSerializer.Serialize(noteIds));
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
                members.Add(reader.GetString(0));
            return (IReadOnlySet<string>)members;
        }, cancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task<string?> GetRowDatabaseIdAsync(string noteId, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        return await _notes.ReadSharedAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT DatabaseId FROM DatabaseRows WHERE NoteId = $note";
            cmd.Parameters.AddWithValue("$note", noteId);
            return await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false) as string;
        }, cancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task<string?> GetPageDatabaseIdAsync(string noteId, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        return await _notes.ReadSharedAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = $"SELECT Id FROM Databases WHERE HostNoteId = $note AND {IsPage} ORDER BY CreatedAt, Id LIMIT 1";
            cmd.Parameters.AddWithValue("$note", noteId);
            return await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false) as string;
        }, cancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task<bool> IsLiveAsync(string id, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(id);
        return (await ListLiveAsync([id], cancellationToken).ConfigureAwait(false)).Contains(id);
    }

    /// <inheritdoc />
    public async Task<IReadOnlySet<string>> ListLiveAsync(IReadOnlyCollection<string> ids, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(ids);
        var live = new HashSet<string>(StringComparer.Ordinal);
        if (ids.Count == 0)
            return live;

        await InitializeAsync(cancellationToken).ConfigureAwait(false);
        return await _notes.ReadSharedAsync(async (conn, ct) =>
        {
            // One transaction, so the held map and the rows come from the same moment. It is deferred
            // because the default begins immediate, which would take the write lock for a read.
            ct.ThrowIfCancellationRequested();
            await using var tx = conn.BeginTransaction(deferred: true);
            var held = await NoteCommitStore.ReadHeldNoteIdsAsync(conn, tx, ct).ConfigureAwait(false);
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText =
                """
                SELECT d.Id, d.HostNoteId FROM Databases d
                WHERE d.InHostBody = 1
                  AND d.Id IN (SELECT value FROM json_each($ids))
                  AND EXISTS (SELECT 1 FROM Storage s WHERE s.Key = 'note_' || d.HostNoteId)
                """;
            cmd.Parameters.AddWithValue("$ids", JsonSerializer.Serialize(ids));
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
            {
                if (!held.ContainsKey(reader.GetString(1)))
                    live.Add(reader.GetString(0));
            }

            return (IReadOnlySet<string>)live;
        }, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<StoredDatabase?> ReadDatabaseAsync(SqliteConnection conn, SqliteTransaction? tx, string id, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = $"SELECT {DatabaseSqlMap.DatabaseColumns} FROM Databases WHERE Id = $id";
        cmd.Parameters.AddWithValue("$id", id);
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        return await reader.ReadAsync(ct).ConfigureAwait(false) ? DatabaseSqlMap.ReadDatabase(reader) : null;
    }

    private static async Task<StoredRow?> ReadRowAsync(SqliteConnection conn, SqliteTransaction? tx, string noteId, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = $"SELECT {DatabaseSqlMap.RowColumns} FROM DatabaseRows WHERE NoteId = $note";
        cmd.Parameters.AddWithValue("$note", noteId);
        StoredRow stored;
        await using (var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false))
        {
            if (!await reader.ReadAsync(ct).ConfigureAwait(false))
                return null;
            stored = DatabaseSqlMap.ReadRow(reader);
        }

        var orders = await ReadOrdersAsync(conn, tx, stored.Row.DatabaseId, [noteId], ct).ConfigureAwait(false);
        return stored with { Row = WithOrders(stored.Row, orders) };
    }

    private static DatabaseRow WithOrders(DatabaseRow row, Dictionary<string, Dictionary<string, string>> orders) =>
        orders.TryGetValue(row.NoteId, out var ofRow) ? row with { Orders = ofRow } : row;

    // ---- Updates ---------------------------------------------------------------------------------

    /// <inheritdoc />
    public Task<DatabaseRecord?> UpdateAsync(string id, Func<DatabaseRecord, DatabaseRecord?> change, CancellationToken cancellationToken = default) =>
        UpdateWithRowsAsync(id, change, null, cancellationToken);

    /// <inheritdoc />
    public Task<DatabaseRecord?> UpdateWithRowsAsync(
        string id,
        Func<DatabaseRecord, DatabaseRecord?> change,
        Func<DatabaseRow, IReadOnlyDictionary<string, CellValue>?>? changeValues,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(change);
        return UpdateCoreAsync(id, false, (record, _) => change(record) is { } proposed ? new DatabaseRowsChange(proposed, changeValues) : null, cancellationToken);
    }

    /// <inheritdoc />
    public Task<DatabaseRecord?> UpdateWithChangeAsync(
        string id,
        Func<DatabaseRecord, DatabaseRowsChange?> change,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(change);
        return UpdateCoreAsync(id, false, (record, _) => change(record), cancellationToken);
    }

    /// <inheritdoc />
    public Task<DatabaseRecord?> UpdateFromRowsAsync(
        string id,
        Func<DatabaseRecord, IReadOnlyList<DatabaseRow>, DatabaseRowsChange?> change,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(change);
        return UpdateCoreAsync(id, true, (record, rows) => change(record, rows!), cancellationToken);
    }

    private async Task<DatabaseRecord?> UpdateCoreAsync(
        string id,
        bool readRows,
        Func<DatabaseRecord, IReadOnlyList<DatabaseRow>?, DatabaseRowsChange?> plan,
        CancellationToken cancellationToken)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(id);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var wrote = false;
        var result = await _notes.WriteSharedAsync<DatabaseRecord?>(async write =>
        {
            var ct = write.CancellationToken;
            var stored = await ReadDatabaseAsync(write.Connection, write.Transaction, id, ct).ConfigureAwait(false);
            if (stored is null)
                return null;

            var before = stored.Record;
            var rows = readRows ? await ReadRowValuesAsync(write, id).ConfigureAwait(false) : null;
            var decided = plan(before, rows?.Select(r => r.Row).ToList());
            if (decided?.Record is not { } proposed)
                return before;
            var changeValues = decided.ChangeValues;

            // A column keeps the text it is stored as unless the change altered what it means, so a
            // write never rewrites a column it did not touch.
            var properties = Keep(stored.PropertiesJson, DatabaseSchemaCodec.EncodeProperties(before.Properties), DatabaseSchemaCodec.EncodeProperties(proposed.Properties))!;
            var views = Keep(stored.ViewsJson, DatabaseSchemaCodec.EncodeViews(before.Views), DatabaseSchemaCodec.EncodeViews(proposed.Views))!;
            var extra = Keep(stored.ExtraJson, DatabaseSchemaCodec.EncodeExtra(before.Extra), DatabaseSchemaCodec.EncodeExtra(proposed.Extra));

            var changed = properties != stored.PropertiesJson || views != stored.ViewsJson || extra != stored.ExtraJson
                || proposed.HostNoteId != before.HostNoteId || proposed.Placement != before.Placement || proposed.Title != before.Title;
            if (!changed)
            {
                // The cells can still be behind, as when another window has already put the property back.
                wrote = changeValues is not null
                    && await RewriteRowValuesAsync(write, rows ?? await ReadRowValuesAsync(write, id).ConfigureAwait(false), changeValues).ConfigureAwait(false);
                return before;
            }

            var now = _time.GetUtcNow();
            var updated = proposed with { Id = before.Id, CreatedAt = before.CreatedAt, UpdatedAt = now };
            await using var cmd = write.Connection.CreateCommand();
            cmd.Transaction = write.Transaction;
            cmd.CommandText = DatabaseSqlMap.UpdateDatabaseSql;
            DatabaseSqlMap.BindDatabase(cmd, updated, properties, views, extra, now);
            await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
            if (updated.HostNoteId != before.HostNoteId)
                await RecomputeInHostBodyAsync(write, updated.Id, updated.HostNoteId).ConfigureAwait(false);
            if (changeValues is not null)
                await RewriteRowValuesAsync(write, rows ?? await ReadRowValuesAsync(write, id).ConfigureAwait(false), changeValues).ConfigureAwait(false);
            if (decided.Order is { } order)
                await CopyViewOrderAsync(write, id, order).ConfigureAwait(false);
            RememberRemovedViews(before, updated);
            wrote = true;
            return updated;
        }, cancellationToken).ConfigureAwait(false);
        if (wrote)
            RaiseCommitted(id);
        return result;
    }

    /// <summary>Every row of a database as stored, whether or not its note is here or held, in sort key then note id order.</summary>
    private static async Task<List<StoredRow>> ReadRowValuesAsync(NoteCommitStore.SharedWrite write, string databaseId)
    {
        var ct = write.CancellationToken;
        var orders = await ReadOrdersAsync(write.Connection, write.Transaction, databaseId, null, ct).ConfigureAwait(false);
        var stored = new List<StoredRow>();
        await using var read = write.Connection.CreateCommand();
        read.Transaction = write.Transaction;
        read.CommandText = $"SELECT {DatabaseSqlMap.RowColumns} FROM DatabaseRows WHERE DatabaseId = $db ORDER BY SortKey, NoteId";
        read.Parameters.AddWithValue("$db", databaseId);
        await using var reader = await read.ExecuteReaderAsync(ct).ConfigureAwait(false);
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
        {
            var row = DatabaseSqlMap.ReadRow(reader);
            stored.Add(row with { Row = WithOrders(row.Row, orders) });
        }

        return stored;
    }

    /// <summary>
    /// Rewrites the cells of the given rows, changing nothing but the cells column. A row whose cells come back
    /// as they were is not written. True when any row was.
    /// </summary>
    private static async Task<bool> RewriteRowValuesAsync(
        NoteCommitStore.SharedWrite write,
        List<StoredRow> stored,
        Func<DatabaseRow, IReadOnlyDictionary<string, CellValue>?> changeValues)
    {
        var ct = write.CancellationToken;
        await using var cmd = write.Connection.CreateCommand();
        cmd.Transaction = write.Transaction;
        cmd.CommandText = "UPDATE DatabaseRows SET ValuesJson = $values WHERE NoteId = $note";
        cmd.Parameters.Add("$values", SqliteType.Text);
        cmd.Parameters.Add("$note", SqliteType.Text);
        var wrote = false;
        foreach (var (row, valuesJson, _) in stored)
        {
            var noteId = row.NoteId;
            var values = row.Values;
            ct.ThrowIfCancellationRequested();
            if (changeValues(row) is not { } proposed)
                continue;

            var next = Keep(valuesJson, CellValueCodec.EncodeValues(values), CellValueCodec.EncodeValues(proposed))!;
            if (next == valuesJson)
                continue;

            cmd.Parameters["$values"].Value = next;
            cmd.Parameters["$note"].Value = noteId;
            await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
            wrote = true;
        }

        return wrote;
    }

    /// <summary>Sets <c>InHostBody</c> from the host's stored body, which is read inside the transaction.</summary>
    private static async Task RecomputeInHostBodyAsync(NoteCommitStore.SharedWrite write, string databaseId, string hostNoteId)
    {
        var host = await write.GetNoteAsync(hostNoteId).ConfigureAwait(false);
        var inBody = host is not null && DatabaseNoteParticipant.DatabaseIdsIn(host.Blocks).Contains(databaseId);
        await DatabaseNoteParticipant.SetInHostBodyAsync(write.Connection, write.Transaction, databaseId, inBody, write.CancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task<DatabaseRow?> UpdateRowAsync(string noteId, Func<DatabaseRow, DatabaseRow?> change, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        ArgumentNullException.ThrowIfNull(change);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var wrote = false;
        var result = await _notes.WriteSharedAsync<DatabaseRow?>(async write =>
        {
            var ct = write.CancellationToken;
            var stored = await ReadRowAsync(write.Connection, write.Transaction, noteId, ct).ConfigureAwait(false);
            if (stored is null)
                return null;

            var before = stored.Row;
            var proposed = change(before);
            if (proposed is null)
                return before;
            if (!SortKeys.IsValid(proposed.SortKey))
                throw new ArgumentException("The row's sort key is not a valid key.", nameof(change));

            proposed = proposed with { Values = SettleValues(before.Values, proposed.Values) };
            var values = Keep(stored.ValuesJson, CellValueCodec.EncodeValues(before.Values), CellValueCodec.EncodeValues(proposed.Values))!;
            var extra = Keep(stored.ExtraJson, DatabaseSchemaCodec.EncodeExtra(before.Extra), DatabaseSchemaCodec.EncodeExtra(proposed.Extra));

            var valuesChanged = values != stored.ValuesJson;
            var changed = valuesChanged || extra != stored.ExtraJson
                || proposed.SortKey != before.SortKey || proposed.Title != before.Title || proposed.Emoji != before.Emoji
                || proposed.CreatedAt != before.CreatedAt || proposed.ModifiedAt != before.ModifiedAt;
            if (!changed)
                return before;

            // Only a change to the cells counts as an edit; moving a row or refreshing its title copy does not.
            var updatedAt = valuesChanged ? _time.GetUtcNow() : before.UpdatedAt;
            var updated = proposed with { NoteId = before.NoteId, DatabaseId = before.DatabaseId, UpdatedAt = updatedAt };
            await using var cmd = write.Connection.CreateCommand();
            cmd.Transaction = write.Transaction;
            cmd.CommandText = DatabaseSqlMap.UpdateRowSql;
            DatabaseSqlMap.BindRow(cmd, updated, values, extra, updatedAt);
            await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
            wrote = true;
            return updated;
        }, cancellationToken).ConfigureAwait(false);
        if (wrote)
            RaiseCommitted(result?.DatabaseId);
        return result;
    }

    private static readonly IReadOnlyDictionary<string, CellValue> NoCells = new Dictionary<string, CellValue>();

    /// <summary>
    /// The cells a row is stored with after a change. An empty cell is dropped, which clears its key,
    /// unless it is the stored cell untouched. A ref or raw cell must stay exactly as stored, present
    /// and unchanged, because this build reads them and never writes them. Throws
    /// <see cref="ArgumentException"/> naming the property otherwise.
    /// </summary>
    private static Dictionary<string, CellValue> SettleValues(IReadOnlyDictionary<string, CellValue> before, IReadOnlyDictionary<string, CellValue> proposed)
    {
        var settled = new Dictionary<string, CellValue>(proposed.Count, StringComparer.Ordinal);
        foreach (var (propertyId, cell) in proposed)
        {
            var untouched = before.TryGetValue(propertyId, out var stored)
                && CellValueCodec.Encode(stored) == CellValueCodec.Encode(cell);
            if (!untouched && cell is RefCell or RawCell && !cell.IsEmpty)
                throw new ArgumentException($"The cell for property {propertyId} cannot be changed here.", "change");
            if (untouched || !cell.IsEmpty)
                settled[propertyId] = cell;
        }

        foreach (var (propertyId, stored) in before)
        {
            if (stored is RefCell or RawCell && !settled.ContainsKey(propertyId))
                throw new ArgumentException($"The cell for property {propertyId} cannot be changed here.", "change");
        }

        return settled;
    }

    /// <summary>Refuses a create before any note is written when a new row carries a ref or raw cell.</summary>
    private static void SettleNewRows(IReadOnlyList<NewRow> rows)
    {
        foreach (var row in rows)
            SettleValues(NoCells, row.Values ?? NoCells);
    }

    private static string? Keep(string? stored, string? before, string? after) => before == after ? stored : after;

    // ---- Creates ---------------------------------------------------------------------------------

    /// <inheritdoc />
    public async Task<DatabaseResult<DatabaseCreated>> CreateAsync(
        DatabaseRecord database,
        Note? newHostNote,
        IReadOnlyList<NewRow> rows,
        IProgress<int>? progress = null,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(database);
        ArgumentNullException.ThrowIfNull(rows);
        ArgumentException.ThrowIfNullOrWhiteSpace(database.Id);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var wrote = false;
        var result = await _notes.WriteSharedAsync(async write =>
        {
            var ct = write.CancellationToken;
            if (await ReadDatabaseAsync(write.Connection, write.Transaction, database.Id, ct).ConfigureAwait(false) is not null)
                return DatabaseResult<DatabaseCreated>.Fail(DatabaseFailureKind.IdTaken, $"Database {database.Id} already exists.");

            var host = newHostNote;
            if (host?.ParentNoteId is { } parentId
                && (await write.GetHeadAsync(parentId).ConfigureAwait(false) is null || await write.IsNoteHeldAsync(parentId).ConfigureAwait(false)))
                return DatabaseResult<DatabaseCreated>.Fail(DatabaseFailureKind.ParentUnavailable, $"Parent note {parentId} is not available.");

            if (host is null)
            {
                host = await write.GetHeadAsync(database.HostNoteId).ConfigureAwait(false);
                if (host is null || await write.IsNoteHeldAsync(host.NoteId).ConfigureAwait(false))
                    return DatabaseResult<DatabaseCreated>.Fail(DatabaseFailureKind.HostUnavailable, $"Host note {database.HostNoteId} is not available.");
            }

            var notes = new List<Note>(rows.Count + 1);
            if (newHostNote is not null)
                notes.Add(newHostNote);
            SettleNewRows(rows);
            Adopt(host, rows, notes);
            if (await FirstRowOfAsync(write, rows).ConfigureAwait(false) is { } taken)
                return DatabaseResult<DatabaseCreated>.Fail(DatabaseFailureKind.RowTaken, $"Note {taken} already has a row.");

            var created = await write.CreateNotesAsync(notes, progress).ConfigureAwait(false);
            if (!created.IsSuccess)
                return DatabaseResult<DatabaseCreated>.Fail(DatabaseFailureKind.Other, created.ErrorMessage ?? "The notes could not be created.");

            var now = _time.GetUtcNow();
            var record = database with { HostNoteId = host.NoteId, CreatedAt = now, UpdatedAt = now };
            await UpsertDatabaseAsync(write, record).ConfigureAwait(false);
            var made = await InsertRowsAsync(write, record.Id, rows, default, null, now).ConfigureAwait(false);
            wrote = true;
            return DatabaseResult<DatabaseCreated>.Success(new DatabaseCreated(record, made));
        }, cancellationToken).ConfigureAwait(false);
        if (wrote)
            RaiseCommitted(database.Id);
        return result;
    }

    /// <summary>Writes a record whose host is already stored.</summary>
    private static async Task UpsertDatabaseAsync(NoteCommitStore.SharedWrite write, DatabaseRecord record)
    {
        await using (var cmd = write.Connection.CreateCommand())
        {
            cmd.Transaction = write.Transaction;
            cmd.CommandText = DatabaseSqlMap.UpsertDatabaseSql;
            DatabaseSqlMap.BindDatabase(
                cmd,
                record,
                DatabaseSchemaCodec.EncodeProperties(record.Properties),
                DatabaseSchemaCodec.EncodeViews(record.Views),
                DatabaseSchemaCodec.EncodeExtra(record.Extra),
                record.UpdatedAt);
            await cmd.ExecuteNonQueryAsync(write.CancellationToken).ConfigureAwait(false);
        }

        await RecomputeInHostBodyAsync(write, record.Id, record.HostNoteId).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task<DatabaseResult<IReadOnlyList<DatabaseRow>>> CreateRowsAsync(
        string databaseId,
        IReadOnlyList<NewRow> rows,
        string? afterRowId,
        string? beforeRowId = null,
        string? viewId = null,
        IProgress<int>? progress = null,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(databaseId);
        ArgumentNullException.ThrowIfNull(rows);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var wrote = false;
        var result = await _notes.WriteSharedAsync(async write =>
        {
            var ct = write.CancellationToken;
            if (await ReadDatabaseAsync(write.Connection, write.Transaction, databaseId, ct).ConfigureAwait(false) is not { } database)
                return DatabaseResult<IReadOnlyList<DatabaseRow>>.Fail(DatabaseFailureKind.DatabaseMissing, $"Database {databaseId} was not found.");

            var host = await write.GetHeadAsync(database.Record.HostNoteId).ConfigureAwait(false);
            if (host is null || await write.IsNoteHeldAsync(host.NoteId).ConfigureAwait(false))
                return DatabaseResult<IReadOnlyList<DatabaseRow>>.Fail(DatabaseFailureKind.HostUnavailable, $"Host note {database.Record.HostNoteId} is not available.");

            if (viewId is not null && !HasView(database.Record, viewId))
                return DatabaseResult<IReadOnlyList<DatabaseRow>>.Fail(DatabaseFailureKind.ViewMissing, $"View {viewId} is not in database {databaseId}.");

            var slot = await ResolveSlotAsync(write, databaseId, afterRowId, beforeRowId, null, viewId).ConfigureAwait(false);
            if (slot.Failure is { } failure)
                return DatabaseResult<IReadOnlyList<DatabaseRow>>.Fail(failure.Kind, failure.Message);

            var notes = new List<Note>(rows.Count);
            SettleNewRows(rows);
            Adopt(host, rows, notes);
            if (await FirstRowOfAsync(write, rows).ConfigureAwait(false) is { } taken)
                return DatabaseResult<IReadOnlyList<DatabaseRow>>.Fail(DatabaseFailureKind.RowTaken, $"Note {taken} already has a row.");
            var created = await write.CreateNotesAsync(notes, progress).ConfigureAwait(false);
            if (!created.IsSuccess)
                return DatabaseResult<IReadOnlyList<DatabaseRow>>.Fail(DatabaseFailureKind.Other, created.ErrorMessage ?? "The notes could not be created.");

            var made = await InsertRowsAsync(write, databaseId, rows, slot, viewId, _time.GetUtcNow()).ConfigureAwait(false);
            wrote = made.Count > 0;
            return DatabaseResult<IReadOnlyList<DatabaseRow>>.Success(made);
        }, cancellationToken).ConfigureAwait(false);
        if (wrote)
            RaiseCommitted(databaseId);
        return result;
    }

    /// <summary>The keys a new or moved row goes between, or why the neighbours cannot be used.</summary>
    private readonly record struct Slot(string? Lower, string? Upper, DatabaseFailure? Failure);

    /// <summary>
    /// Finds the keys the row goes between in a view, or in the order rows start in when
    /// <paramref name="viewId"/> is null: right after the row above when there is one, else right before the
    /// row below, else at the end. <paramref name="movingNoteId"/> may not be a neighbour.
    /// </summary>
    private static async Task<Slot> ResolveSlotAsync(
        NoteCommitStore.SharedWrite write,
        string databaseId,
        string? afterRowId,
        string? beforeRowId,
        string? movingNoteId,
        string? viewId)
    {
        var after = afterRowId is null ? null : await ReadNeighbourKeyAsync(afterRowId).ConfigureAwait(false);
        var before = beforeRowId is null ? null : await ReadNeighbourKeyAsync(beforeRowId).ConfigureAwait(false);
        if (afterRowId is not null && after is null)
            return Unusable(DatabaseFailureKind.NeighbourNotInDatabase, $"Row {afterRowId} is not in database {databaseId}.");
        if (beforeRowId is not null && before is null)
            return Unusable(DatabaseFailureKind.NeighbourNotInDatabase, $"Row {beforeRowId} is not in database {databaseId}.");
        if ((afterRowId is not null && afterRowId == movingNoteId) || (beforeRowId is not null && beforeRowId == movingNoteId))
            return Unusable(DatabaseFailureKind.NeighboursOutOfOrder, "A row cannot be placed next to itself.");
        if (after is not null && before is not null && string.CompareOrdinal(after, before) >= 0)
            return Unusable(DatabaseFailureKind.NeighboursOutOfOrder, $"Row {afterRowId} does not come before row {beforeRowId}.");

        if (after is not null)
            return new Slot(after, await NextKeyAsync(write, databaseId, after).ConfigureAwait(false), null);
        if (before is not null)
            return new Slot(await PreviousKeyAsync(write, databaseId, before).ConfigureAwait(false), before, null);
        return new Slot(await LastKeyAsync(write, databaseId).ConfigureAwait(false), null, null);

        static Slot Unusable(DatabaseFailureKind kind, string message) => new(null, null, new DatabaseFailure(kind, message));

        async Task<string?> ReadNeighbourKeyAsync(string noteId)
        {
            var stored = await ReadRowAsync(write.Connection, write.Transaction, noteId, write.CancellationToken).ConfigureAwait(false);
            return stored is not null && stored.Row.DatabaseId == databaseId ? stored.Row.KeyIn(viewId) : null;
        }
    }

    /// <summary>Makes each row's note a child of the host, in the host's folder, and adds it to <paramref name="into"/>.</summary>
    private static void Adopt(Note host, IReadOnlyList<NewRow> rows, List<Note> into)
    {
        foreach (var row in rows)
        {
            row.Note.ParentNoteId = host.NoteId;
            row.Note.FolderId = host.FolderId;
            into.Add(row.Note);
        }
    }

    private static async Task<string?> FirstRowOfAsync(NoteCommitStore.SharedWrite write, IReadOnlyList<NewRow> rows)
    {
        if (rows.Count == 0)
            return null;

        await using var cmd = write.Connection.CreateCommand();
        cmd.Transaction = write.Transaction;
        cmd.CommandText = "SELECT NoteId FROM DatabaseRows WHERE NoteId IN (SELECT value FROM json_each($ids)) LIMIT 1";
        cmd.Parameters.AddWithValue("$ids", JsonSerializer.Serialize(rows.Select(row => row.Note.NoteId)));
        return await cmd.ExecuteScalarAsync(write.CancellationToken).ConfigureAwait(false) as string;
    }

    private static async Task<string?> ScalarKeyAsync(NoteCommitStore.SharedWrite write, string sql, string databaseId, string? key)
    {
        await using var cmd = write.Connection.CreateCommand();
        cmd.Transaction = write.Transaction;
        cmd.CommandText = sql;
        cmd.Parameters.AddWithValue("$db", databaseId);
        if (key is not null)
            cmd.Parameters.AddWithValue("$key", key);
        return await cmd.ExecuteScalarAsync(write.CancellationToken).ConfigureAwait(false) as string;
    }

    /// <summary>
    /// Writes one row per new row, whose notes have just been created, in order inside <paramref name="slot"/>.
    /// With a view, the slot is a place in that view only: the rows start after every other row, so they are
    /// last in the other views, and get an entry in the view unless the slot is at the end too.
    /// </summary>
    private static async Task<IReadOnlyList<DatabaseRow>> InsertRowsAsync(
        NoteCommitStore.SharedWrite write,
        string databaseId,
        IReadOnlyList<NewRow> rows,
        Slot slot,
        string? viewId,
        DateTimeOffset now)
    {
        if (rows.Count == 0)
            return [];

        var keyed = new List<KeyedRow>(rows.Count);
        if (viewId is null || slot.Upper is null)
        {
            var key = slot.Lower;
            foreach (var row in rows)
                keyed.Add(new KeyedRow(row, key = SortKeys.Between(key, slot.Upper), null));
        }
        else
        {
            var last = await LastKeyAsync(write, databaseId).ConfigureAwait(false);
            var key = slot.Lower;
            foreach (var row in rows)
            {
                last = SortKeys.Between(last, null);
                key = SortKeys.Between(key, slot.Upper);
                keyed.Add(new KeyedRow(row, last, new Dictionary<string, string>(StringComparer.Ordinal) { [viewId] = key }));
            }
        }

        return await InsertKeyedRowsAsync(write, databaseId, keyed, now).ConfigureAwait(false);
    }

    /// <summary>A new row with the keys it is stored with.</summary>
    private sealed record KeyedRow(NewRow Row, string SortKey, IReadOnlyDictionary<string, string>? Orders);

    /// <summary>Writes new rows with their keys. The projection is copied from the note, which has just been created.</summary>
    private static async Task<IReadOnlyList<DatabaseRow>> InsertKeyedRowsAsync(
        NoteCommitStore.SharedWrite write,
        string databaseId,
        IReadOnlyList<KeyedRow> rows,
        DateTimeOffset now)
    {
        var ct = write.CancellationToken;
        var made = new List<DatabaseRow>(rows.Count);
        await using var cmd = write.Connection.CreateCommand();
        cmd.Transaction = write.Transaction;
        cmd.CommandText = DatabaseSqlMap.UpsertRowSql;

        foreach (var (newRow, sortKey, orders) in rows)
        {
            ct.ThrowIfCancellationRequested();

            var note = newRow.Note;
            var row = new DatabaseRow(
                note.NoteId,
                databaseId,
                sortKey,
                SettleValues(NoCells, newRow.Values ?? NoCells),
                now)
            {
                Title = note.Title,
                Emoji = note.Emoji,
                CreatedAt = DatabaseSqlMap.NoteTime(note.CreatedAt),
                ModifiedAt = DatabaseSqlMap.NoteTime(note.ModifiedAt),
            };
            if (orders is { Count: > 0 })
                row = row with { Orders = orders };

            DatabaseSqlMap.BindRow(cmd, row, CellValueCodec.EncodeValues(row.Values), null, now);
            await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
            made.Add(row);
        }

        await WriteOrdersAsync(write, databaseId, made.SelectMany(row => row.Orders.Select(entry => (row.NoteId, entry.Key, entry.Value)))).ConfigureAwait(false);
        return made;
    }
}
