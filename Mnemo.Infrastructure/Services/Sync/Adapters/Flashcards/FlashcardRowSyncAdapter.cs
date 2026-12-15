using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Sync.Merge;

namespace Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;

/// <summary>Syncs one flashcard table through SQL. A row the trash holds reads as absent.</summary>
internal sealed partial class FlashcardRowSyncAdapter : ISyncPartialScanAdapter
{
    private readonly FlashcardTableSpec _spec;
    private readonly IFlashcardStore _store;
    private readonly ITrashService _trash;
    private IReadOnlyDictionary<string, HashSet<string>> _liveParents = new Dictionary<string, HashSet<string>>();

    // The parent ids the last scan looked up. Null after a full scan because that looks up all of them.
    private IReadOnlyDictionary<string, HashSet<string>>? _checkedParents;

    public FlashcardRowSyncAdapter(FlashcardTableSpec spec, IFlashcardStore store, ITrashService trash)
    {
        _spec = spec;
        _store = store;
        _trash = trash;
    }

    public string Kind => _spec.Kind;

    public int SchemaVersion => 1;

    public int Tier => _spec.Tier;

    // A parent takes its children to the trash with it. Parents are deleted first.
    public int DeleteTier => _spec.Tier;

    public async Task<IReadOnlyList<SyncEntity>> ScanAsync(CancellationToken cancellationToken)
    {
        var (entities, parents) = await _store.ReadAsync(async (conn, ct) =>
        {
            var found = new List<SyncEntity>();
            await using (var cmd = conn.CreateCommand())
            {
                cmd.CommandText = $"{Select()} WHERE {_spec.Live("t")} ORDER BY t.{_spec.IdColumn};";
                await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
                while (await reader.ReadAsync(ct).ConfigureAwait(false))
                    found.Add(new SyncEntity(reader.GetString(0), Project(reader)));
            }

            var live = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
            if (_spec.DirectDeletes)
            {
                foreach (var parent in _spec.Parents)
                    live[parent.Column] = await LiveIdsAsync(conn, ParentOf(parent), ct).ConfigureAwait(false);
            }
            return (found, live);
        }, cancellationToken).ConfigureAwait(false);

        _liveParents = parents;
        _checkedParents = null;
        return entities;
    }

    public async Task<SyncApplyResult> ApplyAsync(string entityId, string? body, string? expectedLocalBody, CancellationToken cancellationToken)
    {
        if (body is null)
            return await DeleteAsync(entityId, expectedLocalBody, cancellationToken).ConfigureAwait(false);

        var (result, restore) = await _store.WriteAsync(
            (conn, tx, ct) => WriteAsync(conn, tx, entityId, body, expectedLocalBody, ct), cancellationToken).ConfigureAwait(false);
        if (restore is null)
            return result;

        // The trash writes through the store itself. The release has to wait until this write has committed.
        await _trash.RestoreAsync(new[] { restore }, cancellationToken: cancellationToken).ConfigureAwait(false);
        return new SyncApplyResult(SyncApplyStatus.Applied, await ReadProjectionAsync(entityId, cancellationToken).ConfigureAwait(false));
    }

    public string Merge(SyncMergeInput input) =>
        _spec.Merge?.Invoke(input)
        ?? JsonMerge.MergeObject(input.BaseBody, input.LocalBody, input.LocalHlc, input.RemoteBody, input.RemoteHlc);

    /// <summary>False for a row whose parent was not live at the last scan. The engine asks right after a
    /// scan.</summary>
    public bool CountsAsDirectDelete(string entityId, string? lastKnownBody)
    {
        if (!_spec.DirectDeletes)
            return false;
        if (lastKnownBody is null)
            return true;
        var body = Parse(lastKnownBody);
        foreach (var parent in _spec.Parents)
        {
            if (ParentValue(parent, entityId, body) is not { } parentId
                || !_liveParents.TryGetValue(parent.Column, out var live)
                || live.Contains(parentId))
                continue;
            if (_checkedParents is null || (_checkedParents.TryGetValue(parent.Column, out var checkedIds) && checkedIds.Contains(parentId)))
                return false;
        }
        return true;
    }

    /// <returns>The result and the trash entry to release. The entry is only set when the row has its own.</returns>
    private async Task<(SyncApplyResult Result, string? Restore)> WriteAsync(
        SqliteConnection conn, SqliteTransaction tx, string id, string body, string? expected, CancellationToken ct)
    {
        var current = await ProjectAsync(conn, tx, id, ct).ConfigureAwait(false);
        if (current == body)
            return (new SyncApplyResult(SyncApplyStatus.Applied, current), null);
        if (current != expected)
            return (new SyncApplyResult(SyncApplyStatus.Stale), null);

        var row = Parse(body);
        var held = current is null && await ExistsAsync(conn, tx, _spec, id, live: false, ct).ConfigureAwait(false);
        var parentsLive = true;
        foreach (var parent in _spec.Parents)
        {
            var parentId = ParentValue(parent, id, row);
            if (parentId is null)
            {
                if (parent.Required)
                    return (new SyncApplyResult(SyncApplyStatus.MissingDependency), null);
                continue;
            }
            if (!await ExistsAsync(conn, tx, ParentOf(parent), parentId, live: false, ct).ConfigureAwait(false))
                return (new SyncApplyResult(SyncApplyStatus.MissingDependency), null);
            parentsLive &= await ExistsAsync(conn, tx, ParentOf(parent), parentId, live: true, ct).ConfigureAwait(false);
        }
        // A held row takes the fields and stays held. Its parents therefore only need to exist.
        if (!held && !parentsLive)
            return (new SyncApplyResult(SyncApplyStatus.MissingDependency), null);

        // The move or delete of the other card has not arrived yet. It will free the slot.
        if (await SlotTakenAsync(conn, tx, id, row, ct).ConfigureAwait(false))
            return (new SyncApplyResult(SyncApplyStatus.MissingDependency), null);

        var restore = held && parentsLive ? await OwnEntryAsync(conn, tx, id, ct).ConfigureAwait(false) : null;

        await using (var cmd = conn.CreateCommand())
        {
            cmd.Transaction = tx;
            var values = string.Join(", ", _spec.Columns.Select((_, i) => FlashcardSyncColumns.Parameter(i)));
            var update = string.Join(", ", _spec.Columns.Select(c => $"{c.Name} = excluded.{c.Name}"));
            cmd.CommandText = $"""
                INSERT INTO {_spec.Table} ({_spec.IdColumn}, {FlashcardSyncColumns.Names(_spec.Columns)})
                VALUES ($id, {values})
                ON CONFLICT({_spec.IdColumn}) DO UPDATE SET {update};
                """;
            cmd.Parameters.AddWithValue("$id", id);
            FlashcardSyncColumns.Bind(cmd, _spec.Columns, row);
            await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
        }

        return (new SyncApplyResult(SyncApplyStatus.Applied, await ProjectAsync(conn, tx, id, ct).ConfigureAwait(false)), restore);
    }

    private async Task<SyncApplyResult> DeleteAsync(string id, string? expected, CancellationToken cancellationToken)
    {
        switch (_spec.Delete)
        {
            case FlashcardDeleteRule.Trash:
            {
                var current = await ReadProjectionAsync(id, cancellationToken).ConfigureAwait(false);
                if (current is null)
                    return new SyncApplyResult(SyncApplyStatus.Applied);
                if (current != expected)
                    return new SyncApplyResult(SyncApplyStatus.Stale);
                // Checked and trashed in two steps. A row the trash did not take is reported as changed.
                await _trash.DeleteAsync(new[] { new TrashDeleteRequest(_spec.TrashKind!, id) }, cancellationToken).ConfigureAwait(false);
                return await ReadProjectionAsync(id, cancellationToken).ConfigureAwait(false) is null
                    ? new SyncApplyResult(SyncApplyStatus.Applied)
                    : new SyncApplyResult(SyncApplyStatus.Stale);
            }
            case FlashcardDeleteRule.Remove:
                return await _store.WriteAsync(async (conn, tx, ct) =>
                {
                    var current = await ProjectAsync(conn, tx, id, ct).ConfigureAwait(false);
                    if (current is null)
                        return new SyncApplyResult(SyncApplyStatus.Applied);
                    if (current != expected)
                        return new SyncApplyResult(SyncApplyStatus.Stale);

                    // A kept row is recorded as deleted here. The next scan then sends it again as live.
                    await using var cmd = conn.CreateCommand();
                    cmd.Transaction = tx;
                    cmd.CommandText = $"DELETE FROM {_spec.Table} WHERE {_spec.IdColumn} = $id AND NOT ({_spec.KeepWhen ?? "0"});";
                    cmd.Parameters.AddWithValue("$id", id);
                    await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
                    return new SyncApplyResult(SyncApplyStatus.Applied);
                }, cancellationToken).ConfigureAwait(false);
            default:
            {
                var current = await ReadProjectionAsync(id, cancellationToken).ConfigureAwait(false);
                if (current is null)
                    return new SyncApplyResult(SyncApplyStatus.Applied);
                return current != expected
                    ? new SyncApplyResult(SyncApplyStatus.Stale)
                    : new SyncApplyResult(SyncApplyStatus.Applied, current);
            }
        }
    }

    private string Select() =>
        $"SELECT t.{_spec.IdColumn}, {FlashcardSyncColumns.Names(_spec.Columns, "t")} FROM {_spec.Table} t";

    private string Project(SqliteDataReader reader)
    {
        var body = FlashcardSyncColumns.Read(reader, _spec.Columns, first: 1);
        if (_spec.IdProperty is { } idProperty)
            body[idProperty] = reader.GetString(0);
        return JsonMerge.Canonical(body);
    }

    private Task<string?> ReadProjectionAsync(string id, CancellationToken cancellationToken) =>
        _store.ReadAsync((conn, ct) => ProjectAsync(conn, null, id, ct), cancellationToken);

    /// <summary>The body of the live row. Null when it is absent or not live.</summary>
    private async Task<string?> ProjectAsync(SqliteConnection conn, SqliteTransaction? tx, string id, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = $"{Select()} WHERE t.{_spec.IdColumn} = $id AND {_spec.Live("t")};";
        cmd.Parameters.AddWithValue("$id", id);
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        return await reader.ReadAsync(ct).ConfigureAwait(false) ? Project(reader) : null;
    }

    /// <summary>The trash entry of the row itself. Null when a parent row shares its entry with it.</summary>
    private async Task<string?> OwnEntryAsync(SqliteConnection conn, SqliteTransaction tx, string id, CancellationToken ct)
    {
        if (!HasTrash(_spec))
            return null;

        string? entry;
        var parentIds = new List<(FlashcardTableSpec Spec, string Id)>();
        await using (var cmd = conn.CreateCommand())
        {
            cmd.Transaction = tx;
            var columns = _spec.Parents.Select(p => ", t." + p.Column);
            cmd.CommandText = $"SELECT t.TrashId{string.Concat(columns)} FROM {_spec.Table} t WHERE t.{_spec.IdColumn} = $id;";
            cmd.Parameters.AddWithValue("$id", id);
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            if (!await reader.ReadAsync(ct).ConfigureAwait(false) || reader.IsDBNull(0))
                return null;
            entry = reader.GetString(0);
            for (var i = 0; i < _spec.Parents.Count; i++)
            {
                if (!reader.IsDBNull(i + 1))
                    parentIds.Add((ParentOf(_spec.Parents[i]), reader.GetString(i + 1)));
            }
        }

        foreach (var (spec, parentId) in parentIds.Where(p => HasTrash(p.Spec)))
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = $"SELECT 1 FROM {spec.Table} WHERE {spec.IdColumn} = $id AND TrashId = $entry LIMIT 1;";
            cmd.Parameters.AddWithValue("$id", parentId);
            cmd.Parameters.AddWithValue("$entry", entry);
            if (await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false) is not null)
                return null;
        }
        return entry;
    }

    private static bool HasTrash(FlashcardTableSpec spec) => spec.LocalOnly.Contains("TrashId");

    private static async Task<bool> ExistsAsync(
        SqliteConnection conn, SqliteTransaction? tx, FlashcardTableSpec spec, string id, bool live, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = $"SELECT 1 FROM {spec.Table} t WHERE t.{spec.IdColumn} = $id{(live ? " AND " + spec.Live("t") : "")} LIMIT 1;";
        cmd.Parameters.AddWithValue("$id", id);
        return await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false) is not null;
    }

    private static async Task<HashSet<string>> LiveIdsAsync(SqliteConnection conn, FlashcardTableSpec spec, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = $"SELECT t.{spec.IdColumn} FROM {spec.Table} t WHERE {spec.Live("t")};";
        var ids = new HashSet<string>(StringComparer.Ordinal);
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
            ids.Add(reader.GetString(0));
        return ids;
    }

    private async Task<bool> SlotTakenAsync(SqliteConnection conn, SqliteTransaction tx, string id, JsonObject row, CancellationToken ct)
    {
        if (_spec.UniqueTogether.Count == 0)
            return false;
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        var clauses = new List<string>();
        for (var i = 0; i < _spec.UniqueTogether.Count; i++)
        {
            var column = _spec.Columns.Single(c => c.Name == _spec.UniqueTogether[i]);
            // A null never collides in a SQLite unique index.
            if (row[column.Property] is not { } value)
                return false;
            clauses.Add($"{column.Name} = $u{i}");
            cmd.Parameters.AddWithValue($"$u{i}", value.GetValue<string>());
        }
        cmd.CommandText = $"SELECT 1 FROM {_spec.Table} WHERE {string.Join(" AND ", clauses)} AND {_spec.IdColumn} <> $id LIMIT 1;";
        cmd.Parameters.AddWithValue("$id", id);
        return await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false) is not null;
    }

    private FlashcardTableSpec ParentOf(FlashcardParentRef parent) => parent.Parent ?? _spec;

    private string? ParentValue(FlashcardParentRef parent, string id, JsonObject row)
    {
        if (parent.Column == _spec.IdColumn)
            return id;
        var property = _spec.Columns.Single(c => c.Name == parent.Column).Property;
        return row[property]?.GetValue<string>();
    }

    private static JsonObject Parse(string body) =>
        JsonNode.Parse(body) as JsonObject ?? throw new InvalidOperationException("A synced flashcard row body was not an object.");
}
