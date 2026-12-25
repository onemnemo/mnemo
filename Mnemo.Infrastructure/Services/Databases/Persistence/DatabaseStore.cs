using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services.Databases.Export;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Databases.Persistence;

/// <summary>
/// SQLite-backed <see cref="IDatabaseStore"/>. It has no connection of its own. Writes run on the note store's writer
/// through <see cref="NoteCommitStore.WriteSharedAsync{T}"/>. A database and the notes it makes then share one gate
/// and one transaction. Reads open short-lived connections.
/// </summary>
public sealed partial class DatabaseStore : IDatabaseStore
{
    private readonly NoteCommitStore _notes;
    private readonly ILoggerService _logger;
    private readonly TimeProvider _time;
    private readonly IChangeOriginAccessor? _origin;
    private readonly SidGenerator _sids;
    private readonly SemaphoreSlim _initGate = new(1, 1);
    private volatile bool _initialized;

    /// <param name="notes">The note store whose writer and gate every write here uses.</param>
    /// <param name="time">Clock the stamps come from. Defaults to the system clock.</param>
    /// <param name="origin">Names the writer behind each <see cref="Committed"/> notice. Optional.</param>
    /// <param name="sids">Makes the ids of the options a batch adds. Defaults to random ones.</param>
    public DatabaseStore(NoteCommitStore notes, ILoggerService logger, TimeProvider? time = null, IChangeOriginAccessor? origin = null, SidGenerator? sids = null)
    {
        _notes = notes;
        _logger = logger;
        _time = time ?? TimeProvider.System;
        _origin = origin;
        _sids = sids ?? new SidGenerator();
    }

    /// <inheritdoc />
    public event EventHandler<DatabaseCommit>? Committed;

    /// <summary>
    /// Raises <see cref="Committed"/> with the current writer. A null id means any database. A failing handler is
    /// logged and never fails the write.
    /// </summary>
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

            // Note writes may only start reporting to the tables now that the tables exist.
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

    /// <summary>Records <see cref="DatabaseStoreSchema.TargetVersion"/> when the file is on an older version or on none.</summary>
    private async Task EnsureSchemaVersionAsync(NoteCommitStore.SharedWrite write)
    {
        var ct = write.CancellationToken;
        var current = await SqliteCommands.ScalarAsync(write.Connection, write.Transaction, "SELECT MAX(Version) FROM DatabaseSchemaVersion;", ct).ConfigureAwait(false);
        var version = current is null || current == DBNull.Value ? 0 : Convert.ToInt32(current);
        if (version >= DatabaseStoreSchema.TargetVersion)
            return;

        await SqliteCommands.ExecuteAsync(
            write.Connection,
            write.Transaction,
            "INSERT OR IGNORE INTO DatabaseSchemaVersion (Version, AppliedAt) VALUES ($v, $at);",
            ct,
            ("$v", DatabaseStoreSchema.TargetVersion),
            ("$at", SqlTime.Write(_time.GetUtcNow()))).ConfigureAwait(false);
    }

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
            var sql = $"SELECT {DatabaseSqlMap.DatabaseColumns} FROM Databases WHERE HostNoteId = $host ORDER BY Id";
            return (IReadOnlyList<DatabaseRecord>)await SqliteCommands.ListAsync(conn, null, sql, reader => DatabaseSqlMap.ReadDatabase(reader).Record, ct, ("$host", hostNoteId)).ConfigureAwait(false);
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
            // One deferred transaction. A row is then never read without the entry written with it.
            ct.ThrowIfCancellationRequested();
            await using var tx = conn.BeginTransaction(deferred: true);
            var orders = await ReadOrdersAsync(conn, tx, databaseId, null, ct).ConfigureAwait(false);
            var sql = $"SELECT {DatabaseSqlMap.RowColumns} FROM DatabaseRows WHERE DatabaseId = $db AND CreatedAt IS NOT NULL ORDER BY SortKey, NoteId";
            var rows = await SqliteCommands.ListAsync(conn, tx, sql, reader => DatabaseSqlMap.ReadRow(reader).Row, ct, ("$db", databaseId)).ConfigureAwait(false);
            return (IReadOnlyList<DatabaseRow>)[.. rows.Where(row => !held.ContainsKey(row.NoteId)).Select(row => WithOrders(row, orders))];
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
            var total = Convert.ToInt32(await SqliteCommands.ScalarAsync(
                conn,
                tx,
                $"SELECT COUNT(*) FROM DatabaseRows r WHERE {shown}",
                ct,
                ("$db", databaseId),
                ("$trash", NoteCommitStore.NoteTrashKey)).ConfigureAwait(false));

            var rows = await SqliteCommands.ListAsync(
                conn,
                tx,
                $"""
                SELECT {DatabaseSqlMap.RowColumns} FROM DatabaseRows WHERE NoteId IN (
                    SELECT r.NoteId FROM DatabaseRows r
                    LEFT JOIN DatabaseRowOrders o ON o.DatabaseId = r.DatabaseId AND o.NoteId = r.NoteId AND o.ViewId = $view
                    WHERE {shown}
                    ORDER BY COALESCE(o.SortKey, r.SortKey), r.NoteId
                    LIMIT $limit)
                """,
                reader => DatabaseSqlMap.ReadRow(reader).Row,
                ct,
                ("$db", databaseId),
                ("$trash", NoteCommitStore.NoteTrashKey),
                ("$view", DatabaseTables.FirstView(stored.Record)?.Id),
                ("$limit", limit)).ConfigureAwait(false);

            var orders = await ReadOrdersAsync(conn, tx, databaseId, [.. rows.Select(row => row.NoteId)], ct).ConfigureAwait(false);
            // The outer query has no order. This applies the order of the inner one again.
            return new FirstRows(DatabaseTables.InFirstViewOrder(stored.Record, [.. rows.Select(row => WithOrders(row, orders))]), total);
        }, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>The ids the trash holds, with its storage key as <c>$trash</c>. No rows when nothing was ever in it.</summary>
    private const string HeldNoteIdsSql = "SELECT key FROM json_each((SELECT Value FROM Storage WHERE Key = $trash)) WHERE key IS NOT NULL";

    /// <inheritdoc />
    public Task<IReadOnlySet<string>> ListHiddenRowIdsAsync(CancellationToken cancellationToken = default) =>
        // No InitializeAsync so a failed start-up init never puts a write behind a search.
        _notes.ReadSharedAsync(async (conn, ct) =>
        {
            const string sql =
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
            var ids = await SqliteCommands.ListAsync(conn, null, sql, reader => reader.GetString(0), ct, ("$trash", NoteCommitStore.NoteTrashKey)).ConfigureAwait(false);
            return (IReadOnlySet<string>)ids.ToHashSet(StringComparer.Ordinal);
        }, cancellationToken);

    /// <inheritdoc />
    public async Task<IReadOnlyDictionary<string, string>> ListTrashedRowIdsAsync(CancellationToken cancellationToken = default)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);
        return await _notes.ReadSharedAsync(async (conn, ct) =>
        {
            const string sql =
                $"""
                WITH RECURSIVE trashed(Id, Page) AS (
                    SELECT d.Id, d.HostNoteId FROM Databases d WHERE d.HostNoteId IN ({HeldNoteIdsSql})
                    UNION
                    SELECT d.Id, t.Page FROM Databases d JOIN DatabaseRows r ON r.NoteId = d.HostNoteId JOIN trashed t ON t.Id = r.DatabaseId)
                SELECT r.NoteId, t.Page FROM DatabaseRows r JOIN trashed t ON t.Id = r.DatabaseId
                """;
            var rows = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var (row, page) in await SqliteCommands.ListAsync(conn, null, sql, reader => (reader.GetString(0), reader.GetString(1)), ct, ("$trash", NoteCommitStore.NoteTrashKey)).ConfigureAwait(false))
                rows.TryAdd(row, page);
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
            {
                try
                {
                    records.Add(DatabaseSqlMap.ReadDatabase(reader).Record);
                }
                catch (InvalidDataException ex)
                {
                    _logger.Error("Databases", "A database could not be read and is left out of the list.", ex);
                }
            }

            return (IReadOnlyList<DatabaseRecord>)records;
        }, cancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyDictionary<string, string>> ListHostNoteIdsAsync(CancellationToken cancellationToken = default)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);
        return await ReadIdPairsAsync("SELECT Id, HostNoteId FROM Databases", cancellationToken).ConfigureAwait(false);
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
        // The last one read is kept. The query therefore returns the oldest last.
        ReadIdPairsAsync($"SELECT HostNoteId, Id FROM Databases WHERE {IsPage} ORDER BY CreatedAt DESC, Id DESC", cancellationToken);

    private const string IsPage = $"Placement = '{DatabaseNames.PlacementPage}' AND InHostBody = 1";

    private Task<IReadOnlyDictionary<string, string>> ReadIdPairsAsync(string sql, CancellationToken cancellationToken) =>
        // No InitializeAsync so a failed start-up init never puts a write behind a note list read.
        _notes.ReadSharedAsync(async (conn, ct) =>
        {
            var map = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var (key, value) in await SqliteCommands.ListAsync(conn, null, sql, reader => (reader.GetString(0), reader.GetString(1)), ct).ConfigureAwait(false))
                map[key] = value;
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
        if (noteIds.Count == 0)
            return new HashSet<string>();

        await InitializeAsync(cancellationToken).ConfigureAwait(false);
        return await _notes.ReadSharedAsync(async (conn, ct) =>
        {
            var members = await SqliteCommands.ListAsync(
                conn,
                null,
                "SELECT NoteId FROM DatabaseRows WHERE DatabaseId = $db AND NoteId IN (SELECT value FROM json_each($ids))",
                reader => reader.GetString(0),
                ct,
                ("$db", databaseId),
                ("$ids", JsonSerializer.Serialize(noteIds))).ConfigureAwait(false);
            return (IReadOnlySet<string>)members.ToHashSet(StringComparer.Ordinal);
        }, cancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task<string?> GetRowDatabaseIdAsync(string noteId, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        return await _notes.ReadSharedAsync(async (conn, ct) =>
        {
            return await SqliteCommands.ScalarAsync(conn, null, "SELECT DatabaseId FROM DatabaseRows WHERE NoteId = $note", ct, ("$note", noteId)).ConfigureAwait(false) as string;
        }, cancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task<string?> GetPageDatabaseIdAsync(string noteId, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        return await _notes.ReadSharedAsync(async (conn, ct) =>
        {
            return await SqliteCommands.ScalarAsync(
                conn,
                null,
                $"SELECT Id FROM Databases WHERE HostNoteId = $note AND {IsPage} ORDER BY CreatedAt, Id LIMIT 1",
                ct,
                ("$note", noteId)).ConfigureAwait(false) as string;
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
            // One transaction so the trash and the rows come from the same moment. It is deferred because the default
            // begins immediate and would take the write lock for a read.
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

    /// <inheritdoc />
    public Task<DatabaseRecord?> UpdateAsync(string id, Func<DatabaseRecord, DatabaseRecord?> change, CancellationToken cancellationToken = default) =>
        UpdateWithChangeAsync(id, record => new DatabaseRowsChange(change(record), null), cancellationToken);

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

            // A column keeps its stored text unless the change altered its meaning. A write then never rewrites a
            // column it did not touch.
            var properties = Keep(stored.PropertiesJson, DatabaseSchemaCodec.EncodeProperties(before.Properties), DatabaseSchemaCodec.EncodeProperties(proposed.Properties))!;
            var views = Keep(stored.ViewsJson, DatabaseSchemaCodec.EncodeViews(before.Views), DatabaseSchemaCodec.EncodeViews(proposed.Views))!;
            var extra = Keep(stored.ExtraJson, DatabaseSchemaCodec.EncodeExtra(before.Extra), DatabaseSchemaCodec.EncodeExtra(proposed.Extra));

            var changed = properties != stored.PropertiesJson || views != stored.ViewsJson || extra != stored.ExtraJson
                || proposed.HostNoteId != before.HostNoteId || proposed.Placement != before.Placement || proposed.Title != before.Title;
            if (!changed)
            {
                // The cells can still be behind. This happens when another window has already put the property back.
                wrote = changeValues is not null
                    && await RewriteRowValuesAsync(write, rows ?? await ReadRowValuesAsync(write, id).ConfigureAwait(false), changeValues).ConfigureAwait(false);
                return before;
            }

            ReadBack(properties, views, extra);
            var now = LaterThan(before.UpdatedAt);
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

    /// <summary>Every row of a database by sort key and then note id, also one whose note is in the trash or not here.</summary>
    private static async Task<List<StoredRow>> ReadRowValuesAsync(NoteCommitStore.SharedWrite write, string databaseId)
    {
        var ct = write.CancellationToken;
        var orders = await ReadOrdersAsync(write.Connection, write.Transaction, databaseId, null, ct).ConfigureAwait(false);
        var sql = $"SELECT {DatabaseSqlMap.RowColumns} FROM DatabaseRows WHERE DatabaseId = $db ORDER BY SortKey, NoteId";
        var stored = await SqliteCommands.ListAsync(write.Connection, write.Transaction, sql, DatabaseSqlMap.ReadRow, ct, ("$db", databaseId)).ConfigureAwait(false);
        return [.. stored.Select(row => row with { Row = WithOrders(row.Row, orders) })];
    }

    /// <summary>
    /// Rewrites the cells of the given rows and nothing but the cells column. A row whose cells do not change is not
    /// written. True when any row was written.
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

            proposed = proposed with { Values = CellsToStore(before.Values, proposed.Values) };
            var values = Keep(stored.ValuesJson, CellValueCodec.EncodeValues(before.Values), CellValueCodec.EncodeValues(proposed.Values))!;
            var extra = Keep(stored.ExtraJson, DatabaseSchemaCodec.EncodeExtra(before.Extra), DatabaseSchemaCodec.EncodeExtra(proposed.Extra));

            var valuesChanged = values != stored.ValuesJson;
            var changed = valuesChanged || extra != stored.ExtraJson
                || proposed.SortKey != before.SortKey || proposed.Title != before.Title || proposed.Emoji != before.Emoji
                || proposed.CreatedAt != before.CreatedAt || proposed.ModifiedAt != before.ModifiedAt;
            if (!changed)
                return before;

            // Only a cell change counts as an edit. Moving a row or refreshing its title copy does not.
            var updatedAt = valuesChanged ? LaterThan(before.UpdatedAt) : before.UpdatedAt;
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
    /// The cells a row is stored with after a change. An empty cell is dropped and that clears its key, unless it is
    /// the stored cell untouched. This version never writes a <c>ref</c> cell or one it cannot read. Those must stay
    /// as stored. Otherwise throws <see cref="ArgumentException"/> naming the property.
    /// </summary>
    private static Dictionary<string, CellValue> CellsToStore(IReadOnlyDictionary<string, CellValue> before, IReadOnlyDictionary<string, CellValue> proposed)
    {
        var kept = new Dictionary<string, CellValue>(proposed.Count, StringComparer.Ordinal);
        foreach (var (propertyId, cell) in proposed)
        {
            var untouched = before.TryGetValue(propertyId, out var stored)
                && CellValueCodec.Encode(stored) == CellValueCodec.Encode(cell);
            if (!untouched && cell is RefCell or RawCell && !cell.IsEmpty)
                throw new ArgumentException($"The cell for property {propertyId} cannot be changed here.", "change");
            if (untouched || !cell.IsEmpty)
                kept[propertyId] = cell;
        }

        foreach (var (propertyId, stored) in before)
        {
            if (stored is RefCell or RawCell && !kept.ContainsKey(propertyId))
                throw new ArgumentException($"The cell for property {propertyId} cannot be changed here.", "change");
        }

        return kept;
    }

    /// <summary>Refuses a create before any note is written when a new row has a cell this version cannot write.</summary>
    private static void CheckNewRows(IReadOnlyList<NewRow> rows)
    {
        foreach (var row in rows)
            CellsToStore(NoCells, row.Values ?? NoCells);
    }

    private static string? Keep(string? stored, string? before, string? after) => before == after ? stored : after;

    private DateTimeOffset LaterThan(DateTimeOffset stamp) => Later(_time.GetUtcNow(), stamp);

    /// <summary>
    /// The time of an edit. It is right after the replaced stamp when the clock was set back. The web drops an answer
    /// with an older stamp than the one it has.
    /// </summary>
    private static DateTimeOffset Later(DateTimeOffset now, DateTimeOffset stamp) => now > stamp ? now : stamp.AddTicks(1);

    /// <summary>
    /// Throws <see cref="JsonException"/> when the new text could not be read again so the change rolls back.
    /// </summary>
    private static void ReadBack(string properties, string views, string? extra)
    {
        DatabaseSchemaCodec.DecodeProperties(properties);
        DatabaseSchemaCodec.DecodeViews(views);
        DatabaseSchemaCodec.DecodeExtra(extra);
    }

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
                return DatabaseResult<DatabaseCreated>.Refuse(DatabaseFailureKind.IdTaken, $"Database {database.Id} already exists.");

            var host = newHostNote;
            if (host?.ParentNoteId is { } parentId
                && (await write.GetHeadAsync(parentId).ConfigureAwait(false) is null || await write.IsNoteHeldAsync(parentId).ConfigureAwait(false)))
                return DatabaseResult<DatabaseCreated>.Refuse(DatabaseFailureKind.ParentUnavailable, $"Parent note {parentId} is not available.");

            if (host is null)
            {
                host = await write.GetHeadAsync(database.HostNoteId).ConfigureAwait(false);
                if (host is null || await write.IsNoteHeldAsync(host.NoteId).ConfigureAwait(false))
                    return DatabaseResult<DatabaseCreated>.Refuse(DatabaseFailureKind.HostUnavailable, $"Host note {database.HostNoteId} is not available.");
            }

            var notes = new List<Note>(rows.Count + 1);
            if (newHostNote is not null)
                notes.Add(newHostNote);
            CheckNewRows(rows);
            Adopt(host, rows, notes);
            if (await FirstRowOfAsync(write, rows).ConfigureAwait(false) is { } taken)
                return DatabaseResult<DatabaseCreated>.Refuse(DatabaseFailureKind.RowTaken, $"Note {taken} already has a row.");

            var created = await write.CreateNotesAsync(notes, progress).ConfigureAwait(false);
            if (!created.IsSuccess)
                return DatabaseResult<DatabaseCreated>.Refuse(DatabaseFailureKind.Other, created.ErrorMessage ?? "The notes could not be created.");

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
                return DatabaseResult<IReadOnlyList<DatabaseRow>>.Refuse(DatabaseFailureKind.DatabaseMissing, $"Database {databaseId} was not found.");

            var host = await write.GetHeadAsync(database.Record.HostNoteId).ConfigureAwait(false);
            if (host is null || await write.IsNoteHeldAsync(host.NoteId).ConfigureAwait(false))
                return DatabaseResult<IReadOnlyList<DatabaseRow>>.Refuse(DatabaseFailureKind.HostUnavailable, $"Host note {database.Record.HostNoteId} is not available.");

            if (viewId is not null && !HasView(database.Record, viewId))
                return DatabaseResult<IReadOnlyList<DatabaseRow>>.Refuse(DatabaseFailureKind.ViewMissing, $"View {viewId} is not in database {databaseId}.");

            var slot = await ResolveSlotAsync(write, databaseId, afterRowId, beforeRowId, null, viewId).ConfigureAwait(false);
            if (slot.Failure is { } failure)
                return DatabaseResult<IReadOnlyList<DatabaseRow>>.Refuse(failure.Kind, failure.Message);

            var notes = new List<Note>(rows.Count);
            CheckNewRows(rows);
            Adopt(host, rows, notes);
            if (await FirstRowOfAsync(write, rows).ConfigureAwait(false) is { } taken)
                return DatabaseResult<IReadOnlyList<DatabaseRow>>.Refuse(DatabaseFailureKind.RowTaken, $"Note {taken} already has a row.");
            var created = await write.CreateNotesAsync(notes, progress).ConfigureAwait(false);
            if (!created.IsSuccess)
                return DatabaseResult<IReadOnlyList<DatabaseRow>>.Refuse(DatabaseFailureKind.Other, created.ErrorMessage ?? "The notes could not be created.");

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
    /// Finds the keys the row goes between in a view. A null <paramref name="viewId"/> uses the order rows start in.
    /// The row goes right after the row above when there is one, else right before the row below and else at the end.
    /// <paramref name="movingNoteId"/> may not be a neighbour.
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

        return await SqliteCommands.ScalarAsync(
            write.Connection,
            write.Transaction,
            "SELECT NoteId FROM DatabaseRows WHERE NoteId IN (SELECT value FROM json_each($ids)) LIMIT 1",
            write.CancellationToken,
            ("$ids", JsonSerializer.Serialize(rows.Select(row => row.Note.NoteId)))).ConfigureAwait(false) as string;
    }

    /// <summary>
    /// Writes one row per new row in order inside <paramref name="slot"/>. Their notes have just been created. With a
    /// view the slot is a place in that view only. The rows then start after every other row so they are last in the
    /// other views. They get an entry in the view unless the slot is also at the end.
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

    /// <summary>
    /// Writes new rows with their keys. The projection is copied from the note that has just been created.
    /// </summary>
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
                CellsToStore(NoCells, newRow.Values ?? NoCells),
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
