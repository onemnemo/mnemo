using System.Collections.Concurrent;
using System.Globalization;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Databases.Persistence;

/// <summary>
/// The place of rows in each view. A row placed in a view has an entry in <c>DatabaseRowOrders</c>; any
/// other row sits by its <see cref="DatabaseRow.SortKey"/>. Entries and sort keys are compared with each
/// other, so every key minted here is placed against both tables.
/// </summary>
public sealed partial class DatabaseStore
{
    /// <summary>Views taken out since the store opened. An undo can bring one back under its id, so its entries are not swept.</summary>
    private readonly ConcurrentDictionary<(string DatabaseId, string ViewId), byte> _removedViews = new();

    /// <inheritdoc />
    public async Task<DatabaseResult<RowPlaced>> PlaceRowAsync(
        string noteId,
        string viewId,
        string? afterRowId,
        string? beforeRowId,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        ArgumentException.ThrowIfNullOrWhiteSpace(viewId);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var result = await _notes.WriteSharedAsync(async write =>
        {
            var (row, refused) = await ReadPlacedRowAsync(write, noteId, viewId).ConfigureAwait(false);
            if (row is null)
                return refused!;

            var slot = await ResolveSlotAsync(write, row.DatabaseId, afterRowId, beforeRowId, noteId, viewId).ConfigureAwait(false);
            if (slot.Failure is { } failure)
                return DatabaseResult<RowPlaced>.Fail(failure.Kind, failure.Message);

            var key = SortKeys.Between(slot.Lower, slot.Upper);
            await WriteOrdersAsync(write, row.DatabaseId, [(noteId, viewId, key)]).ConfigureAwait(false);
            return Placed(row, viewId, key);
        }, cancellationToken).ConfigureAwait(false);
        if (result.IsSuccess)
            RaiseCommitted(result.Value!.Row.DatabaseId);
        return result;
    }

    /// <inheritdoc />
    public async Task<DatabaseResult<RowPlaced>> RestoreRowPlaceAsync(
        string noteId,
        string viewId,
        string? expect,
        string? set,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        ArgumentException.ThrowIfNullOrWhiteSpace(viewId);
        if (set is not null && !SortKeys.IsValid(set))
            throw new ArgumentException("Not a valid sort key.", nameof(set));
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var wrote = false;
        var result = await _notes.WriteSharedAsync(async write =>
        {
            var (row, refused) = await ReadPlacedRowAsync(write, noteId, viewId).ConfigureAwait(false);
            if (row is null)
                return refused!;

            var current = row.Orders.GetValueOrDefault(viewId);
            if (current != expect)
                return DatabaseResult<RowPlaced>.Fail(DatabaseFailureKind.RowMoved, $"Row {noteId} has been moved in view {viewId} since.");

            if (current == set)
                return Placed(row, viewId, set);

            if (set is null)
                await DeleteOrderAsync(write, row.DatabaseId, noteId, viewId).ConfigureAwait(false);
            else
                await WriteOrdersAsync(write, row.DatabaseId, [(noteId, viewId, set)]).ConfigureAwait(false);
            wrote = true;
            return Placed(row, viewId, set);
        }, cancellationToken).ConfigureAwait(false);
        if (wrote)
            RaiseCommitted(result.Value?.Row.DatabaseId);
        return result;
    }

    private static DatabaseResult<RowPlaced> Placed(DatabaseRow row, string viewId, string? key)
    {
        var orders = new Dictionary<string, string>(row.Orders, StringComparer.Ordinal);
        orders.Remove(viewId, out var previous);
        if (key is not null)
            orders[viewId] = key;
        return DatabaseResult<RowPlaced>.Success(new RowPlaced(row with { Orders = orders }, previous));
    }

    private static async Task<(DatabaseRow? Row, DatabaseResult<RowPlaced>? Refused)> ReadPlacedRowAsync(NoteCommitStore.SharedWrite write, string noteId, string viewId)
    {
        var ct = write.CancellationToken;
        if (await ReadRowAsync(write.Connection, write.Transaction, noteId, ct).ConfigureAwait(false) is not { } stored)
            return (null, DatabaseResult<RowPlaced>.Fail(DatabaseFailureKind.RowMissing, $"Row {noteId} was not found."));
        if (await ReadDatabaseAsync(write.Connection, write.Transaction, stored.Row.DatabaseId, ct).ConfigureAwait(false) is not { } database)
            return (null, DatabaseResult<RowPlaced>.Fail(DatabaseFailureKind.DatabaseMissing, $"Database {stored.Row.DatabaseId} was not found."));
        return HasView(database.Record, viewId)
            ? (stored.Row, null)
            : (null, DatabaseResult<RowPlaced>.Fail(DatabaseFailureKind.ViewMissing, $"View {viewId} is not in database {stored.Row.DatabaseId}."));
    }

    /// <summary>Whether the database has the view and this build can read it.</summary>
    private static bool HasView(DatabaseRecord record, string viewId) => record.Views.Any(view => view.Item?.Id == viewId);

    /// <summary>The ids of the views, those this build cannot read included.</summary>
    private static HashSet<string> ViewIds(DatabaseRecord record) => DatabaseSchemaCodec.CollectIds([], record.Views);

    // ---- Reads -----------------------------------------------------------------------------------

    /// <summary>The entries of a database's rows by note id, for the given rows or for all when <paramref name="noteIds"/> is null. A row with none is left out.</summary>
    private static async Task<Dictionary<string, Dictionary<string, string>>> ReadOrdersAsync(
        SqliteConnection conn,
        SqliteTransaction? tx,
        string databaseId,
        IReadOnlyCollection<string>? noteIds,
        CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT NoteId, ViewId, SortKey FROM DatabaseRowOrders WHERE DatabaseId = $db"
            + (noteIds is null ? string.Empty : " AND NoteId IN (SELECT value FROM json_each($ids))");
        cmd.Parameters.AddWithValue("$db", databaseId);
        if (noteIds is not null)
            cmd.Parameters.AddWithValue("$ids", JsonSerializer.Serialize(noteIds));

        var orders = new Dictionary<string, Dictionary<string, string>>(StringComparer.Ordinal);
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
        {
            var noteId = reader.GetString(0);
            if (!orders.TryGetValue(noteId, out var ofRow))
                orders[noteId] = ofRow = new Dictionary<string, string>(StringComparer.Ordinal);
            ofRow[reader.GetString(1)] = reader.GetString(2);
        }

        return orders;
    }

    /// <summary>The key a row between two places must stay under: the lowest key above <paramref name="key"/> in either table, or null.</summary>
    /// <remarks>
    /// It ignores which view a key belongs to. That can only bring the bound closer, and it needs two index
    /// lookups where the next row of one view needs a scan.
    /// </remarks>
    private static Task<string?> NextKeyAsync(NoteCommitStore.SharedWrite write, string databaseId, string key) =>
        ScalarKeyAsync(
            write,
            """
            SELECT MIN(K) FROM (
                SELECT MIN(SortKey) AS K FROM DatabaseRows WHERE DatabaseId = $db AND SortKey > $key
                UNION ALL
                SELECT MIN(SortKey) FROM DatabaseRowOrders WHERE DatabaseId = $db AND SortKey > $key)
            """,
            databaseId,
            key);

    /// <summary>The highest key below <paramref name="key"/> in either table, by the same rule as <see cref="NextKeyAsync"/>, or null.</summary>
    private static Task<string?> PreviousKeyAsync(NoteCommitStore.SharedWrite write, string databaseId, string key) =>
        ScalarKeyAsync(
            write,
            """
            SELECT MAX(K) FROM (
                SELECT MAX(SortKey) AS K FROM DatabaseRows WHERE DatabaseId = $db AND SortKey < $key
                UNION ALL
                SELECT MAX(SortKey) FROM DatabaseRowOrders WHERE DatabaseId = $db AND SortKey < $key)
            """,
            databaseId,
            key);

    /// <summary>The highest key of the database in either table, or null. A row above it is last in every view.</summary>
    private static Task<string?> LastKeyAsync(NoteCommitStore.SharedWrite write, string databaseId) =>
        ScalarKeyAsync(
            write,
            """
            SELECT MAX(K) FROM (
                SELECT MAX(SortKey) AS K FROM DatabaseRows WHERE DatabaseId = $db
                UNION ALL
                SELECT MAX(SortKey) FROM DatabaseRowOrders WHERE DatabaseId = $db)
            """,
            databaseId,
            null);

    // ---- Writes ----------------------------------------------------------------------------------

    private static async Task WriteOrdersAsync(NoteCommitStore.SharedWrite write, string databaseId, IEnumerable<(string NoteId, string ViewId, string Key)> entries)
    {
        await using var cmd = write.Connection.CreateCommand();
        cmd.Transaction = write.Transaction;
        cmd.CommandText =
            """
            INSERT INTO DatabaseRowOrders (DatabaseId, NoteId, ViewId, SortKey) VALUES ($db, $note, $view, $sort)
            ON CONFLICT(DatabaseId, NoteId, ViewId) DO UPDATE SET SortKey = excluded.SortKey
            """;
        cmd.Parameters.AddWithValue("$db", databaseId);
        cmd.Parameters.Add("$note", SqliteType.Text);
        cmd.Parameters.Add("$view", SqliteType.Text);
        cmd.Parameters.Add("$sort", SqliteType.Text);
        foreach (var (noteId, viewId, key) in entries)
        {
            write.CancellationToken.ThrowIfCancellationRequested();
            cmd.Parameters["$note"].Value = noteId;
            cmd.Parameters["$view"].Value = viewId;
            cmd.Parameters["$sort"].Value = key;
            await cmd.ExecuteNonQueryAsync(write.CancellationToken).ConfigureAwait(false);
        }
    }

    /// <summary>Removes a row's entry in one view, or its entries in every view when <paramref name="viewId"/> is null.</summary>
    private static async Task DeleteOrderAsync(NoteCommitStore.SharedWrite write, string databaseId, string noteId, string? viewId)
    {
        await using var cmd = write.Connection.CreateCommand();
        cmd.Transaction = write.Transaction;
        cmd.CommandText = "DELETE FROM DatabaseRowOrders WHERE DatabaseId = $db AND NoteId = $note AND ($view IS NULL OR ViewId = $view)";
        cmd.Parameters.AddWithValue("$db", databaseId);
        cmd.Parameters.AddWithValue("$note", noteId);
        cmd.Parameters.AddWithValue("$view", (object?)viewId ?? DBNull.Value);
        await cmd.ExecuteNonQueryAsync(write.CancellationToken).ConfigureAwait(false);
    }

    /// <summary>Gives a view the entries of another, so both show the same order until one of them changes.</summary>
    private static async Task CopyViewOrderAsync(NoteCommitStore.SharedWrite write, string databaseId, ViewOrderCopy copy)
    {
        await using var cmd = write.Connection.CreateCommand();
        cmd.Transaction = write.Transaction;
        cmd.CommandText =
            """
            INSERT INTO DatabaseRowOrders (DatabaseId, NoteId, ViewId, SortKey)
            SELECT DatabaseId, NoteId, $to, SortKey FROM DatabaseRowOrders WHERE DatabaseId = $db AND ViewId = $from
            ON CONFLICT(DatabaseId, NoteId, ViewId) DO UPDATE SET SortKey = excluded.SortKey
            """;
        cmd.Parameters.AddWithValue("$db", databaseId);
        cmd.Parameters.AddWithValue("$from", copy.FromViewId);
        cmd.Parameters.AddWithValue("$to", copy.ToViewId);
        await cmd.ExecuteNonQueryAsync(write.CancellationToken).ConfigureAwait(false);
    }

    private void RememberRemovedViews(DatabaseRecord before, DatabaseRecord after)
    {
        var kept = ViewIds(after);
        foreach (var viewId in ViewIds(before).Where(viewId => !kept.Contains(viewId)))
            _removedViews[(before.Id, viewId)] = 0;
    }

    // ---- Repair ----------------------------------------------------------------------------------

    /// <summary>
    /// Removes entries whose database, row or view is gone. A database whose views cannot be read keeps
    /// its entries, and so does a view taken out since the store opened.
    /// </summary>
    private async Task SweepOrdersAsync(CancellationToken cancellationToken)
    {
        // Read first, so a start with nothing to sweep takes no write.
        var (orphans, stale) = await _notes.ReadSharedAsync(async (conn, ct) =>
        {
            var found = await SqliteCommands.ScalarAsync(conn, null, $"SELECT EXISTS(SELECT 1 FROM DatabaseRowOrders WHERE {OrphanOrder});", ct).ConfigureAwait(false);
            var used = new List<(string DatabaseId, string ViewId)>();
            await using (var cmd = conn.CreateCommand())
            {
                cmd.CommandText = "SELECT DISTINCT DatabaseId, ViewId FROM DatabaseRowOrders";
                await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
                while (await reader.ReadAsync(ct).ConfigureAwait(false))
                    used.Add((reader.GetString(0), reader.GetString(1)));
            }

            var gone = new List<(string DatabaseId, List<string> ViewIds)>();
            foreach (var group in used.GroupBy(entry => entry.DatabaseId, entry => entry.ViewId, StringComparer.Ordinal))
            {
                if (await GoneViewsAsync(conn, null, group.Key, group, ct).ConfigureAwait(false) is { Count: > 0 } viewIds)
                    gone.Add((group.Key, viewIds));
            }

            return (Convert.ToInt64(found, CultureInfo.InvariantCulture) != 0, gone);
        }, cancellationToken).ConfigureAwait(false);

        if (orphans)
        {
            await _notes.WriteSharedAsync(async write =>
            {
                await using var cmd = write.Connection.CreateCommand();
                cmd.Transaction = write.Transaction;
                cmd.CommandText = $"DELETE FROM DatabaseRowOrders WHERE {OrphanOrder}";
                return await cmd.ExecuteNonQueryAsync(write.CancellationToken).ConfigureAwait(false);
            }, cancellationToken).ConfigureAwait(false);
        }

        foreach (var (databaseId, viewIds) in stale)
        {
            await _notes.WriteSharedAsync(async write =>
            {
                // Asked again, because an undo may have brought a view back since the read.
                var gone = await GoneViewsAsync(write.Connection, write.Transaction, databaseId, viewIds, write.CancellationToken).ConfigureAwait(false);
                await using var cmd = write.Connection.CreateCommand();
                cmd.Transaction = write.Transaction;
                cmd.CommandText = "DELETE FROM DatabaseRowOrders WHERE DatabaseId = $db AND ViewId IN (SELECT value FROM json_each($views))";
                cmd.Parameters.AddWithValue("$db", databaseId);
                cmd.Parameters.AddWithValue("$views", JsonSerializer.Serialize(gone));
                return await cmd.ExecuteNonQueryAsync(write.CancellationToken).ConfigureAwait(false);
            }, cancellationToken).ConfigureAwait(false);
        }
    }

    /// <summary>Those of the views whose entries can go. None when the database is gone or its record cannot be read.</summary>
    private async Task<List<string>> GoneViewsAsync(SqliteConnection conn, SqliteTransaction? tx, string databaseId, IEnumerable<string> viewIds, CancellationToken ct)
    {
        try
        {
            if (await ReadDatabaseAsync(conn, tx, databaseId, ct).ConfigureAwait(false) is not { } stored)
                return [];

            var present = ViewIds(stored.Record);
            return [.. viewIds.Where(viewId => !present.Contains(viewId) && !_removedViews.ContainsKey((databaseId, viewId)))];
        }
        catch (Exception ex) when (ex is InvalidDataException or FormatException)
        {
            _logger.Warning("Databases", $"The row orders of database {databaseId} were not checked. {ex.Message}");
            return [];
        }
    }

    private const string OrphanOrder =
        """
        NOT EXISTS (SELECT 1 FROM Databases d WHERE d.Id = DatabaseRowOrders.DatabaseId)
        OR NOT EXISTS (SELECT 1 FROM DatabaseRows r WHERE r.NoteId = DatabaseRowOrders.NoteId AND r.DatabaseId = DatabaseRowOrders.DatabaseId)
        """;
}
