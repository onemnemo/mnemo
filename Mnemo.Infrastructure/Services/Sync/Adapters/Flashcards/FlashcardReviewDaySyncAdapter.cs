using System.Globalization;
using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;

namespace Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;

/// <summary>Syncs review history per card and day; an undo travels as a tombstone so the answer cannot come back.</summary>
internal sealed class FlashcardReviewDaySyncAdapter : ISyncPartialScanAdapter
{
    private const int ChunkSize = 500;

    private static readonly ReviewRepository Reviews = new();

    private readonly IFlashcardStore _store;
    private long _rowsRead;

    public FlashcardReviewDaySyncAdapter(IFlashcardStore store) => _store = store;

    public string Kind => FlashcardSyncKinds.ReviewDay;

    public int SchemaVersion => 1;

    public int Tier => 38;

    public int DeleteTier => Tier;

    /// <summary>Review, event and tombstone rows read so far, for checking how much a scan touched.</summary>
    internal long RowsRead => Interlocked.Read(ref _rowsRead);

    public async Task<IReadOnlyList<SyncEntity>> ScanAsync(CancellationToken cancellationToken)
    {
        var days = await _store.ReadAsync((conn, ct) => LoadAsync(conn, null, null, ct), cancellationToken).ConfigureAwait(false);
        return Entities(days, null);
    }

    public async Task<IReadOnlyList<SyncEntity>> ScanAsync(IReadOnlySet<string> entityIds, CancellationToken cancellationToken)
    {
        // A malformed id cannot name a live day, so it is simply not returned.
        var cards = entityIds
            .Select(id => FlashcardReviewDayBody.TrySplitId(id, out var card) ? card : null)
            .OfType<string>()
            .Distinct(StringComparer.Ordinal)
            .Order(StringComparer.Ordinal)
            .ToList();
        if (cards.Count == 0)
            return Array.Empty<SyncEntity>();
        var days = await _store.ReadAsync((conn, ct) => LoadAsync(conn, null, cards, ct), cancellationToken).ConfigureAwait(false);
        return Entities(days, entityIds);
    }

    private static List<SyncEntity> Entities(Dictionary<string, FlashcardReviewDayBody> days, IReadOnlySet<string>? only) =>
        days
            .Where(d => only is null || only.Contains(d.Key))
            .OrderBy(d => d.Key, StringComparer.Ordinal)
            .Select(d => new SyncEntity(d.Key, d.Value.Serialize()))
            .ToList();

    public async Task<SyncApplyResult> ApplyAsync(string entityId, string? body, string? expectedLocalBody, CancellationToken cancellationToken)
    {
        if (body is null)
        {
            // History is never removed by a remote delete; the other device only stopped seeing the card.
            var current = await _store.ReadAsync((conn, ct) => ProjectAsync(conn, null, entityId, ct), cancellationToken).ConfigureAwait(false);
            if (current is null)
                return new SyncApplyResult(SyncApplyStatus.Applied);
            return current != expectedLocalBody
                ? new SyncApplyResult(SyncApplyStatus.Stale)
                : new SyncApplyResult(SyncApplyStatus.Applied, current);
        }

        var incoming = FlashcardReviewDayBody.Parse(body);
        return await _store.WriteAsync(async (conn, tx, ct) =>
        {
            var current = await ProjectAsync(conn, tx, entityId, ct).ConfigureAwait(false);
            if (current == body)
                return new SyncApplyResult(SyncApplyStatus.Applied, current);
            if (current != expectedLocalBody)
                return new SyncApplyResult(SyncApplyStatus.Stale);

            var (cardId, day) = FlashcardReviewDayBody.SplitId(entityId);
            if (!await ExistsAsync(conn, tx, "SELECT 1 FROM FlashcardCards WHERE Id = $v LIMIT 1;", cardId, ct).ConfigureAwait(false))
                return new SyncApplyResult(SyncApplyStatus.MissingDependency);

            var reviews = new List<JsonObject>();
            foreach (var (uid, review) in incoming.Reviews)
            {
                if (incoming.Undone.Contains(uid)
                    || await ExistsAsync(conn, tx, "SELECT 1 FROM FlashcardReviews WHERE Uid = $v LIMIT 1;", uid, ct).ConfigureAwait(false)
                    || await ExistsAsync(conn, tx, "SELECT 1 FROM FlashcardReviewUndone WHERE Uid = $v LIMIT 1;", uid, ct).ConfigureAwait(false))
                    continue;
                reviews.Add(review);
            }
            var events = new List<JsonObject>();
            foreach (var (uid, item) in incoming.Events)
            {
                if (!await ExistsAsync(conn, tx, "SELECT 1 FROM FlashcardReviewEvents WHERE Uid = $v LIMIT 1;", uid, ct).ConfigureAwait(false))
                    events.Add(item);
            }

            foreach (var (id, json) in incoming.Params)
                await EnsureSettingsAsync(conn, tx, id, json, ct).ConfigureAwait(false);
            foreach (var review in reviews)
                await InsertAsync(conn, tx, "FlashcardReviews", FlashcardReviewDayBody.ReviewColumns, review, ct).ConfigureAwait(false);
            foreach (var item in events)
                await InsertAsync(conn, tx, "FlashcardReviewEvents", FlashcardReviewDayBody.EventColumns, item, ct).ConfigureAwait(false);
            var dayStart = FlashcardSqlMap.Ts(new DateTimeOffset(day.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero));
            foreach (var uid in incoming.Undone)
                await UndoAsync(conn, tx, uid, cardId, dayStart, ct).ConfigureAwait(false);

            return new SyncApplyResult(SyncApplyStatus.Applied, await ProjectAsync(conn, tx, entityId, ct).ConfigureAwait(false));
        }, cancellationToken).ConfigureAwait(false);
    }

    public string Merge(SyncMergeInput input) => FlashcardReviewDayBody.Merge(input);

    public bool CountsAsDirectDelete(string entityId, string? lastKnownBody) => false;

    private async Task<string?> ProjectAsync(SqliteConnection conn, SqliteTransaction? tx, string entityId, CancellationToken ct)
    {
        var (cardId, _) = FlashcardReviewDayBody.SplitId(entityId);
        var days = await LoadAsync(conn, tx, new[] { cardId }, ct).ConfigureAwait(false);
        return days.TryGetValue(entityId, out var day) ? day.Serialize() : null;
    }

    /// <summary>Every day of every live card, or of the given cards only.</summary>
    private async Task<Dictionary<string, FlashcardReviewDayBody>> LoadAsync(
        SqliteConnection conn, SqliteTransaction? tx, IReadOnlyList<string>? cardIds, CancellationToken ct)
    {
        var days = new Dictionary<string, FlashcardReviewDayBody>(StringComparer.Ordinal);
        if (cardIds is null)
        {
            await LoadRowsAsync(conn, tx, null, days, ct).ConfigureAwait(false);
        }
        else
        {
            for (var offset = 0; offset < cardIds.Count; offset += ChunkSize)
                await LoadRowsAsync(conn, tx, cardIds.Skip(offset).Take(ChunkSize).ToList(), days, ct).ConfigureAwait(false);
        }

        if (days.Count == 0)
            return days;
        var settings = new Dictionary<string, string>(StringComparer.Ordinal);
        await using (var cmd = Command(conn, tx, "SELECT Id, Json FROM FlashcardSchedulingParams;"))
        await using (var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false))
        {
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
                settings[reader.GetString(0)] = reader.GetString(1);
        }
        foreach (var day in days.Values)
        {
            foreach (var row in day.Reviews.Values.Concat(day.Events.Values))
            {
                if (FlashcardReviewDayBody.ParamsId(row) is { } id && settings.TryGetValue(id, out var json))
                    day.Params[id] = json;
            }
        }
        return days;
    }

    private async Task LoadRowsAsync(
        SqliteConnection conn, SqliteTransaction? tx, IReadOnlyList<string>? cardIds, Dictionary<string, FlashcardReviewDayBody> days, CancellationToken ct)
    {
        FlashcardReviewDayBody Day(string card, string instant)
        {
            var id = FlashcardReviewDayBody.EntityId(card, instant);
            if (!days.TryGetValue(id, out var day))
                days[id] = day = new FlashcardReviewDayBody();
            return day;
        }

        var rows = 0;
        string Live(SqliteCommand cmd) =>
            $"EXISTS (SELECT 1 FROM FlashcardCards c WHERE c.Id = x.CardId AND {FlashcardSyncTables.Cards.Live("c")})"
            + (cardIds is null ? "" : $" AND x.CardId IN ({FlashcardRowSyncAdapter.InList(cmd, cardIds)})");

        await using (var cmd = Command(conn, tx, ""))
        {
            cmd.CommandText = $"SELECT {FlashcardSyncColumns.Names(FlashcardReviewDayBody.ReviewColumns, "x")} FROM FlashcardReviews x WHERE x.Uid IS NOT NULL AND {Live(cmd)};";
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
            {
                var review = FlashcardSyncColumns.Read(reader, FlashcardReviewDayBody.ReviewColumns);
                Day(reader.GetString(1), reader.GetString(5)).Reviews[reader.GetString(0)] = review;
                rows++;
            }
        }

        await using (var cmd = Command(conn, tx, ""))
        {
            cmd.CommandText = $"SELECT {FlashcardSyncColumns.Names(FlashcardReviewDayBody.EventColumns, "x")} FROM FlashcardReviewEvents x WHERE {Live(cmd)};";
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
            {
                var item = FlashcardSyncColumns.Read(reader, FlashcardReviewDayBody.EventColumns);
                Day(reader.GetString(1), reader.GetString(5)).Events[reader.GetString(0)] = item;
                rows++;
            }
        }

        await using (var cmd = Command(conn, tx, ""))
        {
            cmd.CommandText = $"SELECT x.Uid, x.CardId, x.ReviewedAt FROM FlashcardReviewUndone x WHERE {Live(cmd)};";
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
            {
                Day(reader.GetString(1), reader.GetString(2)).Undone.Add(reader.GetString(0));
                rows++;
            }
        }
        Interlocked.Add(ref _rowsRead, rows);
    }

    private static SqliteCommand Command(SqliteConnection conn, SqliteTransaction? tx, string sql)
    {
        var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = sql;
        return cmd;
    }

    private static async Task<bool> ExistsAsync(SqliteConnection conn, SqliteTransaction tx, string sql, string value, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = sql;
        cmd.Parameters.AddWithValue("$v", value);
        return await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false) is not null;
    }

    private static async Task InsertAsync(
        SqliteConnection conn, SqliteTransaction tx, string table, IReadOnlyList<SyncColumn> columns, JsonObject row, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        var values = string.Join(", ", columns.Select((_, i) => FlashcardSyncColumns.Parameter(i)));
        cmd.CommandText = $"INSERT INTO {table} ({FlashcardSyncColumns.Names(columns)}) VALUES ({values});";
        FlashcardSyncColumns.Bind(cmd, columns, row);
        await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }

    private static Task EnsureSettingsAsync(SqliteConnection conn, SqliteTransaction tx, string id, string json, CancellationToken ct) =>
        Reviews.EnsureSettingsAsync(conn, tx, new FlashcardSchedulingSettings(id, json), ct);

    /// <summary>Records the tombstone, then removes the answer if this device has it.</summary>
    private static async Task UndoAsync(SqliteConnection conn, SqliteTransaction tx, string uid, string cardId, string dayStart, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = """
            INSERT OR IGNORE INTO FlashcardReviewUndone (Uid, CardId, ReviewedAt, UndoneAt)
            VALUES ($uid,
                    COALESCE((SELECT CardId FROM FlashcardReviews WHERE Uid = $uid), $card),
                    COALESCE((SELECT ReviewedAt FROM FlashcardReviews WHERE Uid = $uid), $day),
                    $now);
            DELETE FROM FlashcardReviews WHERE Uid = $uid;
            """;
        cmd.Parameters.AddWithValue("$uid", uid);
        cmd.Parameters.AddWithValue("$card", cardId);
        cmd.Parameters.AddWithValue("$day", dayStart);
        cmd.Parameters.AddWithValue("$now", FlashcardSqlMap.Ts(DateTimeOffset.UtcNow));
        await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }
}
