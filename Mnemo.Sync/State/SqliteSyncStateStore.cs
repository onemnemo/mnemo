using System.Globalization;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mnemo.Sync;
using Mnemo.Sync.Engine;

namespace Mnemo.Sync.State;

/// <param name="LibraryId">Empty when no run has linked the state to a library yet.</param>
public sealed record SyncStateLink(string LibraryId, int PinnedVersion, int Quarantined);

/// <summary>
/// Keeps the engine state in its own SQLite file. Entities, the outbox and pending records are
/// rows, and a save writes only what changed since the last one, all in one transaction. The sync
/// file is separate from the library database on purpose: the library has several independent
/// writers, and sync bookkeeping must never wait on them or be rolled back with them.
/// </summary>
public sealed class SqliteSyncStateStore : ISyncStateStore, ISyncStateOutlineStore
{
    private const int SchemaVersion = 1;
    private const string Schema = """
        CREATE TABLE IF NOT EXISTS sync_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS sync_cursor (device TEXT PRIMARY KEY, seq INTEGER NOT NULL) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS sync_entity (kind TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (kind, id)) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS sync_outbox (seq INTEGER PRIMARY KEY, bytes BLOB NOT NULL, hash TEXT NOT NULL, blobs TEXT NOT NULL DEFAULT '[]');
        CREATE TABLE IF NOT EXISTS sync_pending (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, json TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS sync_wanted (name TEXT PRIMARY KEY, attempts INTEGER NOT NULL, next_try INTEGER NOT NULL) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS sync_blob_uploaded (name TEXT PRIMARY KEY) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS sync_blob_unsent (name TEXT PRIMARY KEY) WITHOUT ROWID;
        """;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private readonly string _connectionString;
    private readonly SemaphoreSlim _lock = new(1, 1);
    private readonly HashSet<long> _storedOutbox = new();
    private readonly HashSet<string> _storedPending = new(StringComparer.Ordinal);
    private readonly string _path;
    private bool _schemaReady;

    public SqliteSyncStateStore(string path)
    {
        _path = path;
        _connectionString = new SqliteConnectionStringBuilder { DataSource = path, Pooling = false }.ToString();
    }

    public async Task<SyncState?> LoadAsync(CancellationToken cancellationToken)
    {
        await _lock.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            return await LoadCoreAsync(cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            _lock.Release();
        }
    }

    public async Task SaveAsync(SyncState state, CancellationToken cancellationToken)
    {
        await _lock.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            await SaveCoreAsync(state, cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            _lock.Release();
        }
    }

    /// <summary>
    /// The library this state is pinned to and how many devices are quarantined, without loading the
    /// entities. Null when the file holds no state yet.
    /// </summary>
    public async Task<SyncStateLink?> ReadLinkAsync(CancellationToken cancellationToken)
    {
        await _lock.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            await using var connection = await OpenAsync(cancellationToken).ConfigureAwait(false);
            var meta = new Dictionary<string, string>(StringComparer.Ordinal);
            await ReadAsync(connection, "SELECT key, value FROM sync_meta WHERE key IN ('deviceId', 'libraryId', 'pinnedVersion', 'quarantined')", r => meta[r.GetString(0)] = r.GetString(1), cancellationToken).ConfigureAwait(false);
            if (!meta.ContainsKey("deviceId"))
                return null;
            var quarantined = meta.TryGetValue("quarantined", out var text)
                ? JsonSerializer.Deserialize<Dictionary<string, string>>(text, Json)?.Count ?? 0
                : 0;
            return new SyncStateLink(
                meta.GetValueOrDefault("libraryId", ""),
                int.Parse(meta.GetValueOrDefault("pinnedVersion", "0"), CultureInfo.InvariantCulture),
                quarantined);
        }
        finally
        {
            _lock.Release();
        }
    }

    public async Task<SyncStateOutline?> ReadOutlineAsync(CancellationToken cancellationToken)
    {
        await _lock.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            await using var connection = await OpenAsync(cancellationToken).ConfigureAwait(false);
            var meta = new Dictionary<string, string>(StringComparer.Ordinal);
            await ReadAsync(connection, "SELECT key, value FROM sync_meta WHERE key IN ('deviceId', 'nextSeq', 'quarantined', 'rescan', 'applying')", r => meta[r.GetString(0)] = r.GetString(1), cancellationToken).ConfigureAwait(false);
            if (!meta.TryGetValue("deviceId", out var deviceId))
                return null;
            var cursors = new Dictionary<string, long>(StringComparer.Ordinal);
            await ReadAsync(connection, "SELECT device, seq FROM sync_cursor", r => cursors[r.GetString(0)] = r.GetInt64(1), cancellationToken).ConfigureAwait(false);
            var counts = new long[3];
            await ReadAsync(
                connection,
                "SELECT (SELECT COUNT(*) FROM sync_outbox), (SELECT COUNT(*) FROM sync_pending), (SELECT COUNT(*) FROM sync_blob_unsent)",
                r =>
                {
                    for (var i = 0; i < counts.Length; i++)
                        counts[i] = r.GetInt64(i);
                },
                cancellationToken).ConfigureAwait(false);
            var nextTry = long.MaxValue;
            await ReadAsync(connection, "SELECT MIN(next_try) FROM sync_wanted", r => nextTry = r.IsDBNull(0) ? long.MaxValue : r.GetInt64(0), cancellationToken).ConfigureAwait(false);
            var quarantined = meta.TryGetValue("quarantined", out var quarantinedText) ? JsonSerializer.Deserialize<Dictionary<string, string>>(quarantinedText, Json) ?? new() : new();
            var rescan = meta.TryGetValue("rescan", out var rescanText) ? JsonSerializer.Deserialize<List<string>>(rescanText, Json) ?? new() : new();
            var nextSeq = long.Parse(meta.GetValueOrDefault("nextSeq", "1"), CultureInfo.InvariantCulture);
            return new SyncStateOutline(
                deviceId,
                nextSeq,
                cursors,
                quarantined.Keys.ToHashSet(StringComparer.Ordinal),
                counts[0] > 0 || meta.GetValueOrDefault("applying", "").Length > 0,
                SyncStateOutline.WaitingMark(counts[1], counts[2], rescan.Count),
                nextTry);
        }
        finally
        {
            _lock.Release();
        }
    }

    private async Task<SyncState?> LoadCoreAsync(CancellationToken cancellationToken)
    {
        await using var connection = await OpenAsync(cancellationToken).ConfigureAwait(false);
        var meta = new Dictionary<string, string>(StringComparer.Ordinal);
        await ReadAsync(connection, "SELECT key, value FROM sync_meta", r => meta[r.GetString(0)] = r.GetString(1), cancellationToken).ConfigureAwait(false);
        if (!meta.TryGetValue("deviceId", out var deviceId))
            return null;

        var state = new SyncState
        {
            DeviceId = deviceId,
            NextSeq = long.Parse(meta.GetValueOrDefault("nextSeq", "1"), CultureInfo.InvariantCulture),
            ClockWall = long.Parse(meta.GetValueOrDefault("clockWall", "0"), CultureInfo.InvariantCulture),
            ClockCounter = int.Parse(meta.GetValueOrDefault("clockCounter", "0"), CultureInfo.InvariantCulture),
            PinnedLibraryVersion = int.Parse(meta.GetValueOrDefault("pinnedVersion", "0"), CultureInfo.InvariantCulture),
            LibraryId = meta.GetValueOrDefault("libraryId", ""),
            Applying = meta.TryGetValue("applying", out var applying) && applying.Length > 0 ? applying : null,
            ApplyingHash = meta.TryGetValue("applyingHash", out var applyingHash) && applyingHash.Length > 0 ? applyingHash : null,
        };
        if (meta.TryGetValue("quarantined", out var quarantined))
            state.Quarantined = JsonSerializer.Deserialize<Dictionary<string, string>>(quarantined, Json) ?? new();
        if (meta.TryGetValue("rescan", out var rescan))
            state.RescanIds = new HashSet<string>(JsonSerializer.Deserialize<List<string>>(rescan, Json) ?? new(), StringComparer.Ordinal);
        state.BlobSeedDone = meta.GetValueOrDefault("blobSeed") == "1";
        if (meta.TryGetValue("snapshots", out var snapshots))
            state.Snapshots = JsonSerializer.Deserialize<SnapshotProgress>(snapshots, Json) ?? new();

        await ReadAsync(connection, "SELECT device, seq FROM sync_cursor", r => state.Cursors[r.GetString(0)] = r.GetInt64(1), cancellationToken).ConfigureAwait(false);
        await ReadAsync(
            connection,
            "SELECT kind, id, json FROM sync_entity",
            r => state.Entities[r.GetString(0) + "/" + r.GetString(1)] = JsonSerializer.Deserialize<EntityState>(r.GetString(2), Json)!,
            cancellationToken).ConfigureAwait(false);

        _storedOutbox.Clear();
        await ReadAsync(
            connection,
            "SELECT seq, bytes, hash, blobs FROM sync_outbox ORDER BY seq",
            r =>
            {
                state.Outbox.Add(new OutboxItem
                {
                    Seq = r.GetInt64(0),
                    Bytes = (byte[])r[1],
                    Hash = r.GetString(2),
                    Blobs = JsonSerializer.Deserialize<List<string>>(r.GetString(3), Json) ?? new(),
                });
                _storedOutbox.Add(r.GetInt64(0));
            },
            cancellationToken).ConfigureAwait(false);

        await ReadAsync(
            connection,
            "SELECT name, attempts, next_try FROM sync_wanted",
            r => state.WantedBlobs[r.GetString(0)] = new WantedBlob { Attempts = r.GetInt32(1), NextTryMs = r.GetInt64(2) },
            cancellationToken).ConfigureAwait(false);
        await ReadAsync(connection, "SELECT name FROM sync_blob_uploaded", r => state.UploadedBlobs.Add(r.GetString(0)), cancellationToken).ConfigureAwait(false);
        await ReadAsync(connection, "SELECT name FROM sync_blob_unsent", r => state.UnsentBlobs.Add(r.GetString(0)), cancellationToken).ConfigureAwait(false);

        _storedPending.Clear();
        await ReadAsync(
            connection,
            "SELECT key, json FROM sync_pending ORDER BY id",
            r =>
            {
                state.Pending.Add(JsonSerializer.Deserialize<SyncRecord>(r.GetString(1), Json)!);
                _storedPending.Add(r.GetString(0));
            },
            cancellationToken).ConfigureAwait(false);
        return state;
    }

    private async Task SaveCoreAsync(SyncState state, CancellationToken cancellationToken)
    {
        await using var connection = await OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var transaction = (SqliteTransaction)await connection.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);

        await SetMetaAsync(connection, transaction, "deviceId", state.DeviceId, cancellationToken).ConfigureAwait(false);
        await SetMetaAsync(connection, transaction, "nextSeq", state.NextSeq.ToString(CultureInfo.InvariantCulture), cancellationToken).ConfigureAwait(false);
        await SetMetaAsync(connection, transaction, "clockWall", state.ClockWall.ToString(CultureInfo.InvariantCulture), cancellationToken).ConfigureAwait(false);
        await SetMetaAsync(connection, transaction, "clockCounter", state.ClockCounter.ToString(CultureInfo.InvariantCulture), cancellationToken).ConfigureAwait(false);
        await SetMetaAsync(connection, transaction, "pinnedVersion", state.PinnedLibraryVersion.ToString(CultureInfo.InvariantCulture), cancellationToken).ConfigureAwait(false);
        await SetMetaAsync(connection, transaction, "libraryId", state.LibraryId, cancellationToken).ConfigureAwait(false);
        await SetMetaAsync(connection, transaction, "applying", state.Applying ?? "", cancellationToken).ConfigureAwait(false);
        await SetMetaAsync(connection, transaction, "applyingHash", state.ApplyingHash ?? "", cancellationToken).ConfigureAwait(false);
        await SetMetaAsync(connection, transaction, "quarantined", JsonSerializer.Serialize(state.Quarantined, Json), cancellationToken).ConfigureAwait(false);
        await SetMetaAsync(connection, transaction, "rescan", JsonSerializer.Serialize(state.RescanIds.Order(StringComparer.Ordinal).ToList(), Json), cancellationToken).ConfigureAwait(false);
        if (state.BlobSeedDone)
            await SetMetaAsync(connection, transaction, "blobSeed", "1", cancellationToken).ConfigureAwait(false);
        await SetMetaAsync(connection, transaction, "snapshots", JsonSerializer.Serialize(state.Snapshots, Json), cancellationToken).ConfigureAwait(false);

        foreach (var (device, seq) in state.Cursors)
        {
            await ExecuteAsync(
                connection, transaction,
                "INSERT INTO sync_cursor (device, seq) VALUES ($d, $s) ON CONFLICT(device) DO UPDATE SET seq = excluded.seq",
                cancellationToken, ("$d", device), ("$s", seq)).ConfigureAwait(false);
        }

        foreach (var key in state.DirtyEntities)
        {
            if (!state.Entities.TryGetValue(key, out var entity))
                continue;
            await ExecuteAsync(
                connection, transaction,
                "INSERT INTO sync_entity (kind, id, json) VALUES ($k, $i, $j) ON CONFLICT(kind, id) DO UPDATE SET json = excluded.json",
                cancellationToken, ("$k", entity.Kind), ("$i", entity.Id), ("$j", JsonSerializer.Serialize(entity, Json))).ConfigureAwait(false);
        }

        var outboxNow = state.Outbox.Select(o => o.Seq).ToHashSet();
        foreach (var item in state.Outbox.Where(o => !_storedOutbox.Contains(o.Seq)))
        {
            await ExecuteAsync(
                connection, transaction,
                "INSERT OR REPLACE INTO sync_outbox (seq, bytes, hash, blobs) VALUES ($s, $b, $h, $l)",
                cancellationToken, ("$s", item.Seq), ("$b", item.Bytes), ("$h", item.Hash), ("$l", JsonSerializer.Serialize(item.Blobs, Json))).ConfigureAwait(false);
        }
        foreach (var seq in _storedOutbox.Where(s => !outboxNow.Contains(s)))
            await ExecuteAsync(connection, transaction, "DELETE FROM sync_outbox WHERE seq = $s", cancellationToken, ("$s", seq)).ConfigureAwait(false);

        var pendingNow = new Dictionary<string, SyncRecord>(StringComparer.Ordinal);
        foreach (var record in state.Pending)
            pendingNow.TryAdd(PendingKey(record), record);
        foreach (var (key, record) in pendingNow.Where(p => !_storedPending.Contains(p.Key)))
        {
            await ExecuteAsync(
                connection, transaction,
                "INSERT OR REPLACE INTO sync_pending (key, json) VALUES ($k, $j)",
                cancellationToken, ("$k", key), ("$j", JsonSerializer.Serialize(record, Json))).ConfigureAwait(false);
        }
        foreach (var key in _storedPending.Where(k => !pendingNow.ContainsKey(k)))
            await ExecuteAsync(connection, transaction, "DELETE FROM sync_pending WHERE key = $k", cancellationToken, ("$k", key)).ConfigureAwait(false);

        await SaveBlobsAsync(connection, transaction, state, cancellationToken).ConfigureAwait(false);

        await transaction.CommitAsync(cancellationToken).ConfigureAwait(false);

        // Only after the commit, so a failed save leaves both the file and the bookkeeping as they were.
        _storedOutbox.Clear();
        _storedOutbox.UnionWith(outboxNow);
        _storedPending.Clear();
        _storedPending.UnionWith(pendingNow.Keys);
        state.DirtyEntities.Clear();
        state.DirtyBlobs.Clear();
    }

    private static async Task SaveBlobsAsync(SqliteConnection connection, SqliteTransaction transaction, SyncState state, CancellationToken cancellationToken)
    {
        foreach (var name in state.DirtyBlobs)
        {
            if (state.WantedBlobs.TryGetValue(name, out var wanted))
            {
                await ExecuteAsync(
                    connection, transaction,
                    "INSERT INTO sync_wanted (name, attempts, next_try) VALUES ($n, $a, $t) ON CONFLICT(name) DO UPDATE SET attempts = excluded.attempts, next_try = excluded.next_try",
                    cancellationToken, ("$n", name), ("$a", wanted.Attempts), ("$t", wanted.NextTryMs)).ConfigureAwait(false);
            }
            else
            {
                await ExecuteAsync(connection, transaction, "DELETE FROM sync_wanted WHERE name = $n", cancellationToken, ("$n", name)).ConfigureAwait(false);
            }
            await ExecuteAsync(
                connection, transaction,
                state.UploadedBlobs.Contains(name)
                    ? "INSERT OR IGNORE INTO sync_blob_uploaded (name) VALUES ($n)"
                    : "DELETE FROM sync_blob_uploaded WHERE name = $n",
                cancellationToken, ("$n", name)).ConfigureAwait(false);
            await ExecuteAsync(
                connection, transaction,
                state.UnsentBlobs.Contains(name)
                    ? "INSERT OR IGNORE INTO sync_blob_unsent (name) VALUES ($n)"
                    : "DELETE FROM sync_blob_unsent WHERE name = $n",
                cancellationToken, ("$n", name)).ConfigureAwait(false);
        }
    }

    private static string PendingKey(SyncRecord record) => $"{record.Kind}/{record.EntityId}/{record.Hlc}";

    private async Task<SqliteConnection> OpenAsync(CancellationToken cancellationToken)
    {
        // A store held across runs outlives a state file that was deleted, and the new file needs its tables.
        if (!File.Exists(_path))
            _schemaReady = false;
        var connection = new SqliteConnection(_connectionString);
        try
        {
            await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
            if (_schemaReady)
                return connection;

            await ExecuteAsync(connection, null, Schema, cancellationToken).ConfigureAwait(false);
            // A file written before outbox items named their assets lacks the column.
            var columns = new List<string>();
            await ReadAsync(connection, "SELECT name FROM pragma_table_info('sync_outbox')", r => columns.Add(r.GetString(0)), cancellationToken).ConfigureAwait(false);
            if (!columns.Contains("blobs"))
                await ExecuteAsync(connection, null, "ALTER TABLE sync_outbox ADD COLUMN blobs TEXT NOT NULL DEFAULT '[]'", cancellationToken).ConfigureAwait(false);
            // Setting the version is a write with its own flush, so it runs only when the file lacks it.
            var version = 0L;
            await ReadAsync(connection, "PRAGMA user_version", r => version = r.GetInt64(0), cancellationToken).ConfigureAwait(false);
            if (version != SchemaVersion)
                await ExecuteAsync(connection, null, $"PRAGMA user_version = {SchemaVersion}", cancellationToken).ConfigureAwait(false);
            _schemaReady = true;
            return connection;
        }
        catch
        {
            // A cancelled open would otherwise keep the file locked until the collector runs.
            await connection.DisposeAsync().ConfigureAwait(false);
            throw;
        }
    }

    private static Task SetMetaAsync(SqliteConnection connection, SqliteTransaction transaction, string key, string value, CancellationToken cancellationToken) =>
        ExecuteAsync(
            connection, transaction,
            "INSERT INTO sync_meta (key, value) VALUES ($k, $v) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            cancellationToken, ("$k", key), ("$v", value));

    private static async Task ExecuteAsync(
        SqliteConnection connection,
        SqliteTransaction? transaction,
        string sql,
        CancellationToken cancellationToken,
        params (string Name, object Value)[] parameters)
    {
        await using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = sql;
        foreach (var (name, value) in parameters)
            command.Parameters.AddWithValue(name, value);
        await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    private static async Task ReadAsync(SqliteConnection connection, string sql, Action<SqliteDataReader> row, CancellationToken cancellationToken)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = sql;
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            row(reader);
    }
}
