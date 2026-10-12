using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

public readonly record struct FlashcardDeckCardCounts(int Total, int Active, int Suspended);

/// <summary>Content only. Scheduling lives in IScheduleRepository.</summary>
public interface ICardRepository
{
    Task<Flashcard?> GetAsync(SqliteConnection conn, string cardId, CancellationToken cancellationToken);
    Task<IReadOnlyList<Flashcard>> ListByDeckAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken);

    /// <summary>Found through the cards in this deck. Includes held cards because deleting the deck destroys them.</summary>
    Task<IReadOnlyList<string>> ListFactIdsInDeckAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken);

    /// <summary>A live card is used ahead of a held one.</summary>
    Task<string?> GetFactDeckAsync(SqliteConnection conn, string factId, CancellationToken cancellationToken);

    Task<FlashcardDeckCardCounts> GetCountsAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken);
    Task<FlashcardCardPage> GetPageAsync(SqliteConnection conn, FlashcardCardQuery query, DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>Reads only the tags, so a large deck does not load all of its cards.</summary>
    Task<IReadOnlyList<string>> ListTagsAsync(SqliteConnection conn, string? deckId, CancellationToken cancellationToken);

    Task<IReadOnlyList<FlashcardView>> GetActiveViewsAsync(SqliteConnection conn, string deckId, IReadOnlyList<int>? fsrsStates, DateTimeOffset? dueOnOrBefore, int limit, DateTimeOffset? notBuriedAt, CancellationToken cancellationToken);
    Task<IReadOnlyList<Flashcard>> SearchAsync(SqliteConnection conn, string text, FlashcardSearchScope scope, int limit, CancellationToken cancellationToken);

    Task InsertAsync(SqliteConnection conn, SqliteTransaction tx, Flashcard card, CancellationToken cancellationToken);

    /// <summary>Uses ON CONFLICT DO UPDATE because REPLACE would cascade delete the 1:1 scheduling row.</summary>
    Task UpsertAsync(SqliteConnection conn, SqliteTransaction tx, Flashcard card, CancellationToken cancellationToken);

    Task UpdateAsync(SqliteConnection conn, SqliteTransaction tx, Flashcard card, CancellationToken cancellationToken);
    Task DeleteManyAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyList<string> cardIds, CancellationToken cancellationToken);
    Task MoveManyAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyList<string> cardIds, string targetDeckId, DateTimeOffset now, CancellationToken cancellationToken);
    Task SetSuspendedAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyList<string> cardIds, bool suspended, DateTimeOffset now, CancellationToken cancellationToken);
    Task SetFlaggedAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyList<string> cardIds, bool flagged, DateTimeOffset now, CancellationToken cancellationToken);
}

/// <inheritdoc />
public sealed class CardRepository : ICardRepository
{
    private const string SelectColumns =
        "c.Id, c.DeckId, c.Type, c.Front, c.Back, c.TagsJson, c.State, c.IsFlagged, c.AttachmentsJson, " +
        "c.SourceType, c.SourceId, c.SourceLabel, c.CreatedAt, c.UpdatedAt, c.FactId, c.LayoutKey";

    private const int CardColumnCount = 16;

    /// <summary>Keeps held cards out of every ordinary read.</summary>
    private const string Live = "c.TrashId IS NULL";

    private const string ScheduleColumns =
        "s.CardId, s.DueDate, s.Stability, s.Difficulty, s.Reps, s.Lapses, s.FsrsState, s.LearningStepIndex, " +
        "s.LastReviewedAt, s.BuriedUntil, s.LastReviewUid";

    private readonly ILoggerService? _logger;

    public CardRepository(ILoggerService? logger = null) => _logger = logger;

    public async Task<Flashcard?> GetAsync(SqliteConnection conn, string cardId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = $"SELECT {SelectColumns} FROM FlashcardCards c WHERE c.Id = $id AND {Live} LIMIT 1;";
        cmd.Parameters.AddWithValue("$id", cardId);
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        return await reader.ReadAsync(cancellationToken).ConfigureAwait(false) ? ReadCard(reader, 0) : null;
    }

    public async Task<IReadOnlyList<Flashcard>> ListByDeckAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = $"SELECT {SelectColumns} FROM FlashcardCards c WHERE c.DeckId = $deck AND {Live} ORDER BY c.CreatedAt;";
        cmd.Parameters.AddWithValue("$deck", deckId);
        var list = new List<Flashcard>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            list.Add(ReadCard(reader, 0));
        return list;
    }

    public async Task<IReadOnlyList<string>> ListFactIdsInDeckAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = "SELECT DISTINCT FactId FROM FlashcardCards WHERE DeckId = $deck AND FactId IS NOT NULL;";
        cmd.Parameters.AddWithValue("$deck", deckId);
        var ids = new List<string>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            ids.Add(reader.GetString(0));
        return ids;
    }

    public async Task<string?> GetFactDeckAsync(SqliteConnection conn, string factId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT DeckId FROM FlashcardCards
            WHERE FactId = $fact
            ORDER BY (TrashId IS NULL) DESC, CreatedAt, Id
            LIMIT 1;
            """;
        cmd.Parameters.AddWithValue("$fact", factId);
        return await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) as string;
    }

    public async Task<FlashcardDeckCardCounts> GetCountsAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT COUNT(*),
                   SUM(CASE WHEN State = 0 THEN 1 ELSE 0 END),
                   SUM(CASE WHEN State = 1 THEN 1 ELSE 0 END)
            FROM FlashcardCards WHERE DeckId = $deck AND TrashId IS NULL;
            """;
        cmd.Parameters.AddWithValue("$deck", deckId);
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        if (!await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            return new FlashcardDeckCardCounts(0, 0, 0);
        var total = reader.IsDBNull(0) ? 0 : reader.GetInt32(0);
        var active = reader.IsDBNull(1) ? 0 : reader.GetInt32(1);
        var suspended = reader.IsDBNull(2) ? 0 : reader.GetInt32(2);
        return new FlashcardDeckCardCounts(total, active, suspended);
    }

    public async Task<IReadOnlyList<string>> ListTagsAsync(SqliteConnection conn, string? deckId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        var inDeck = string.IsNullOrWhiteSpace(deckId) ? string.Empty : " AND c.DeckId = $deck";
        cmd.CommandText = $"SELECT DISTINCT c.TagsJson FROM FlashcardCards c WHERE {Live}{inDeck} ORDER BY c.TagsJson;";
        if (inDeck.Length > 0)
            cmd.Parameters.AddWithValue("$deck", deckId);

        var tags = new HashSet<string>(StringComparer.Ordinal);
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            tags.UnionWith(FlashcardSqlMap.ReadTags(reader.GetString(0), _logger, "the tag list"));
        return tags.ToList();
    }

    public async Task<FlashcardCardPage> GetPageAsync(SqliteConnection conn, FlashcardCardQuery query, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var where = new StringBuilder($"WHERE {Live}");
        void Bind(SqliteCommand c)
        {
            c.Parameters.AddWithValue("$now", FlashcardSqlMap.Ts(now));
            if (!string.IsNullOrWhiteSpace(query.DeckId))
                c.Parameters.AddWithValue("$deck", query.DeckId);
            if (!string.IsNullOrWhiteSpace(query.Text))
                c.Parameters.AddWithValue("$text", BuildFtsQuery(query.Text));
            if (!string.IsNullOrWhiteSpace(query.Tag))
                c.Parameters.AddWithValue("$tag", query.Tag);
            if (query.Type is { } type)
                c.Parameters.AddWithValue("$type", (int)type);
            if (!string.IsNullOrWhiteSpace(query.CardTypeId))
                c.Parameters.AddWithValue("$cardType", query.CardTypeId);
            if (query.MinLapses is { } min)
                c.Parameters.AddWithValue("$minLapses", min);
            if (query.MaxLapses is { } max)
                c.Parameters.AddWithValue("$maxLapses", max);
        }

        if (!string.IsNullOrWhiteSpace(query.DeckId))
            where.Append(" AND c.DeckId = $deck");

        switch (query.State)
        {
            case FlashcardCardStateFilter.Due:
                where.Append(" AND c.State = 0 AND s.FsrsState <> 0 AND s.DueDate <= $now");
                break;
            case FlashcardCardStateFilter.New:
                where.Append(" AND c.State = 0 AND s.FsrsState = 0");
                break;
            case FlashcardCardStateFilter.Learning:
                where.Append(" AND c.State = 0 AND s.FsrsState IN (1, 3)");
                break;
            case FlashcardCardStateFilter.Suspended:
                where.Append(" AND c.State = 1");
                break;
            case FlashcardCardStateFilter.Flagged:
                where.Append(" AND c.IsFlagged = 1");
                break;
        }

        if (!string.IsNullOrWhiteSpace(query.Text))
            where.Append(" AND c.rowid IN (SELECT rowid FROM FlashcardCardsFts WHERE FlashcardCardsFts MATCH $text)");
        if (!string.IsNullOrWhiteSpace(query.Tag))
            where.Append(" AND EXISTS (SELECT 1 FROM json_each(c.TagsJson) WHERE json_each.value = $tag)");
        if (query.Type is not null)
            where.Append(" AND c.Type = $type");
        if (!string.IsNullOrWhiteSpace(query.CardTypeId))
            where.Append(" AND EXISTS (SELECT 1 FROM FlashcardFacts f WHERE f.Id = c.FactId AND f.TypeId = $cardType AND f.TrashId IS NULL)");
        if (query.MinLapses is not null)
            where.Append(" AND s.Lapses >= $minLapses");
        if (query.MaxLapses is not null)
            where.Append(" AND s.Lapses <= $maxLapses");

        const string from = "FROM FlashcardCards c JOIN FlashcardScheduling s ON s.CardId = c.Id";
        var joined = $"{from} {where}";

        int total;
        await using (var countCmd = conn.CreateCommand())
        {
            countCmd.CommandText = $"SELECT COUNT(*) {joined};";
            Bind(countCmd);
            total = Convert.ToInt32(await countCmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false));
        }

        var orderColumn = query.Sort switch
        {
            FlashcardCardSort.Front => "c.Front COLLATE NOCASE",
            FlashcardCardSort.Type => "c.Type",
            FlashcardCardSort.Reps => "s.Reps",
            FlashcardCardSort.Lapses => "s.Lapses",
            FlashcardCardSort.Created => "c.CreatedAt",
            _ => "s.DueDate"
        };
        var direction = query.SortDescending ? "DESC" : "ASC";
        // New cards' due dates are queue positions so they sort between due and later.
        var orderBy = query.Sort == FlashcardCardSort.Due
            ? $"CASE WHEN c.State = 1 THEN 3 WHEN s.FsrsState = 0 THEN 1 WHEN s.DueDate > $now THEN 2 ELSE 0 END {direction}, s.DueDate {direction}"
            : $"{orderColumn} {direction}";

        var queue = string.IsNullOrWhiteSpace(query.DeckId)
            ? null
            : await GetIntroQueueAsync(conn, query.DeckId, now, cancellationToken).ConfigureAwait(false);

        var items = new List<FlashcardView>();
        await using (var pageCmd = conn.CreateCommand())
        {
            pageCmd.CommandText =
                $"SELECT {SelectColumns}, {ScheduleColumns} {from} {where} ORDER BY {orderBy}, c.Id LIMIT $limit OFFSET $offset;";
            Bind(pageCmd);
            pageCmd.Parameters.AddWithValue("$limit", Math.Max(1, query.Limit));
            pageCmd.Parameters.AddWithValue("$offset", Math.Max(0, query.Offset));
            await using var reader = await pageCmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
            while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            {
                var card = ReadCard(reader, 0);
                var schedule = ReadSchedule(reader, CardColumnCount);
                // The queue comes from a separate read. A card answered or suspended between the two reads gets no position.
                int? position = queue is not null
                    && card.State == FlashcardCardState.Active
                    && schedule.FsrsState == FlashcardFsrsState.New
                    && queue.TryGetValue(card.Id, out var rank)
                        ? rank
                        : null;
                items.Add(new FlashcardView(card, schedule, position));
            }
        }

        return new FlashcardCardPage(items, total, query.Offset, query.Limit);
    }

    /// <summary>
    /// Maps each of the deck's unburied active new cards to its introduction order. Read once per page because
    /// joining a ranked subquery to every card row took quadratic time.
    /// </summary>
    private static async Task<Dictionary<string, int>> GetIntroQueueAsync(SqliteConnection conn, string deckId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT s.CardId
            FROM FlashcardScheduling s JOIN FlashcardCards c ON c.Id = s.CardId
            WHERE c.DeckId = $deck AND c.State = 0 AND c.TrashId IS NULL AND s.FsrsState = 0
              AND (s.BuriedUntil IS NULL OR s.BuriedUntil <= $now)
            ORDER BY s.DueDate, c.Id;
            """;
        cmd.Parameters.AddWithValue("$deck", deckId);
        cmd.Parameters.AddWithValue("$now", FlashcardSqlMap.Ts(now));
        var queue = new Dictionary<string, int>(StringComparer.Ordinal);
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            queue[reader.GetString(0)] = queue.Count;
        return queue;
    }

    public async Task<IReadOnlyList<FlashcardView>> GetActiveViewsAsync(SqliteConnection conn, string deckId, IReadOnlyList<int>? fsrsStates, DateTimeOffset? dueOnOrBefore, int limit, DateTimeOffset? notBuriedAt, CancellationToken cancellationToken)
    {
        if (limit <= 0)
            return Array.Empty<FlashcardView>();

        var where = new StringBuilder($"WHERE {Live} AND c.DeckId = $deck AND c.State = 0");
        if (fsrsStates is { Count: > 0 })
            where.Append(" AND s.FsrsState IN (").Append(string.Join(", ", fsrsStates)).Append(')');
        if (dueOnOrBefore is not null)
            where.Append(" AND s.DueDate <= $due");
        if (notBuriedAt is not null)
            where.Append(" AND (s.BuriedUntil IS NULL OR s.BuriedUntil <= $unburied)");

        await using var cmd = conn.CreateCommand();
        cmd.CommandText =
            $"SELECT {SelectColumns}, {ScheduleColumns} FROM FlashcardCards c " +
            $"JOIN FlashcardScheduling s ON s.CardId = c.Id {where} ORDER BY s.DueDate, c.Id LIMIT $limit;";
        cmd.Parameters.AddWithValue("$deck", deckId);
        cmd.Parameters.AddWithValue("$limit", limit);
        if (dueOnOrBefore is not null)
            cmd.Parameters.AddWithValue("$due", FlashcardSqlMap.Ts(dueOnOrBefore.Value));
        if (notBuriedAt is not null)
            cmd.Parameters.AddWithValue("$unburied", FlashcardSqlMap.Ts(notBuriedAt.Value));

        var list = new List<FlashcardView>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            list.Add(new FlashcardView(ReadCard(reader, 0), ReadSchedule(reader, CardColumnCount)));
        return list;
    }

    public async Task<IReadOnlyList<Flashcard>> SearchAsync(SqliteConnection conn, string text, FlashcardSearchScope scope, int limit, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(text))
            return Array.Empty<Flashcard>();

        await using var cmd = conn.CreateCommand();
        var stateClause = scope == FlashcardSearchScope.IncludeSuspended ? string.Empty : "AND c.State = 0";
        // bm25 is lower for a better match, so ascending order puts the best hit first.
        cmd.CommandText = $"""
            SELECT {SelectColumns}
            FROM FlashcardCardsFts fts
            JOIN FlashcardCards c ON c.rowid = fts.rowid
            WHERE FlashcardCardsFts MATCH $q AND {Live} {stateClause}
            ORDER BY bm25(FlashcardCardsFts, 3.0, 2.0, 1.0), c.UpdatedAt DESC
            LIMIT $limit;
            """;
        cmd.Parameters.AddWithValue("$q", BuildFtsQuery(text));
        cmd.Parameters.AddWithValue("$limit", Math.Max(1, limit));
        var list = new List<Flashcard>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            list.Add(ReadCard(reader, 0));
        return list;
    }

    public async Task InsertAsync(SqliteConnection conn, SqliteTransaction tx, Flashcard card, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = """
            INSERT INTO FlashcardCards
                (Id, DeckId, Type, Front, Back, FrontRich, BackRich, TagsJson, State, IsFlagged,
                 AttachmentsJson, SourceType, SourceId, SourceLabel, CreatedAt, UpdatedAt, FactId, LayoutKey)
            VALUES ($id, $deck, $type, $front, $back, NULL, NULL, $tags, $state, $flagged,
                 $attach, $srcType, $srcId, $srcLabel, $created, $updated, $fact, $key);
            """;
        BindCard(cmd, card);
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task UpsertAsync(SqliteConnection conn, SqliteTransaction tx, Flashcard card, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = """
            INSERT INTO FlashcardCards
                (Id, DeckId, Type, Front, Back, FrontRich, BackRich, TagsJson, State, IsFlagged,
                 AttachmentsJson, SourceType, SourceId, SourceLabel, CreatedAt, UpdatedAt, FactId, LayoutKey)
            VALUES ($id, $deck, $type, $front, $back, NULL, NULL, $tags, $state, $flagged,
                 $attach, $srcType, $srcId, $srcLabel, $created, $updated, $fact, $key)
            ON CONFLICT(Id) DO UPDATE SET
                DeckId = $deck, Type = $type, Front = $front, Back = $back, TagsJson = $tags,
                State = $state, IsFlagged = $flagged, AttachmentsJson = $attach,
                SourceType = $srcType, SourceId = $srcId, SourceLabel = $srcLabel, UpdatedAt = $updated,
                FactId = $fact, LayoutKey = $key
            WHERE TrashId IS NULL;
            """;
        BindCard(cmd, card);
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task UpdateAsync(SqliteConnection conn, SqliteTransaction tx, Flashcard card, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        // FactId and LayoutKey are not in the SET list so a stale copy cannot blank them.
        cmd.CommandText = """
            UPDATE FlashcardCards SET
                DeckId = $deck, Type = $type, Front = $front, Back = $back, TagsJson = $tags,
                State = $state, IsFlagged = $flagged, AttachmentsJson = $attach,
                SourceType = $srcType, SourceId = $srcId, SourceLabel = $srcLabel, UpdatedAt = $updated
            WHERE Id = $id AND TrashId IS NULL;
            """;
        BindCard(cmd, card);
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task DeleteManyAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyList<string> cardIds, CancellationToken cancellationToken)
    {
        if (cardIds.Count == 0)
            return;
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        var inClause = BuildInClause(cmd, cardIds);
        // Held cards are skipped because only their trash entry can destroy them.
        cmd.CommandText = $"DELETE FROM FlashcardCards WHERE Id IN ({inClause}) AND TrashId IS NULL;";
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task MoveManyAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyList<string> cardIds, string targetDeckId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        if (cardIds.Count == 0)
            return;
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        var inClause = BuildInClause(cmd, cardIds);
        // A held deck cannot take cards in because they would be hidden until it returned.
        cmd.CommandText =
            $"UPDATE FlashcardCards SET DeckId = $deck, UpdatedAt = $now WHERE Id IN ({inClause}) AND TrashId IS NULL " +
            "  AND EXISTS (SELECT 1 FROM FlashcardDecks WHERE Id = $deck AND TrashId IS NULL);";
        cmd.Parameters.AddWithValue("$deck", targetDeckId);
        cmd.Parameters.AddWithValue("$now", FlashcardSqlMap.Ts(now));
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    public Task SetSuspendedAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyList<string> cardIds, bool suspended, DateTimeOffset now, CancellationToken cancellationToken) =>
        SetFlagColumnAsync(conn, tx, cardIds, "State", suspended ? 1 : 0, now, cancellationToken);

    public Task SetFlaggedAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyList<string> cardIds, bool flagged, DateTimeOffset now, CancellationToken cancellationToken) =>
        SetFlagColumnAsync(conn, tx, cardIds, "IsFlagged", flagged ? 1 : 0, now, cancellationToken);

    private static async Task SetFlagColumnAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyList<string> cardIds, string column, int value, DateTimeOffset now, CancellationToken cancellationToken)
    {
        if (cardIds.Count == 0)
            return;
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        var inClause = BuildInClause(cmd, cardIds);
        cmd.CommandText = $"UPDATE FlashcardCards SET {column} = $val, UpdatedAt = $now WHERE Id IN ({inClause}) AND TrashId IS NULL;";
        cmd.Parameters.AddWithValue("$val", value);
        cmd.Parameters.AddWithValue("$now", FlashcardSqlMap.Ts(now));
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    private static string BuildInClause(SqliteCommand cmd, IReadOnlyList<string> ids)
    {
        var names = new string[ids.Count];
        for (var i = 0; i < ids.Count; i++)
        {
            names[i] = "$c" + i.ToString(CultureInfo.InvariantCulture);
            cmd.Parameters.AddWithValue(names[i], ids[i]);
        }
        return string.Join(", ", names);
    }

    private static string BuildFtsQuery(string text)
    {
        // Terms are quoted so FTS operators in typed text are neutralised.
        var terms = text.Split(new[] { ' ', '\t', '\n' }, StringSplitOptions.RemoveEmptyEntries);
        if (terms.Length == 0)
            return "\"\"";
        return string.Join(" AND ", terms.Select(t => "\"" + t.Replace("\"", "\"\"") + "\" *"));
    }

    private static void BindCard(SqliteCommand cmd, Flashcard card)
    {
        var now = card.UpdatedAt == default ? DateTimeOffset.UtcNow : card.UpdatedAt;
        cmd.Parameters.AddWithValue("$id", card.Id);
        cmd.Parameters.AddWithValue("$deck", card.DeckId);
        cmd.Parameters.AddWithValue("$type", (int)card.Type);
        cmd.Parameters.AddWithValue("$front", card.Front);
        cmd.Parameters.AddWithValue("$back", card.Back);
        cmd.Parameters.AddWithValue("$tags", FlashcardSqlMap.Tags(card.Tags));
        cmd.Parameters.AddWithValue("$state", (int)card.State);
        cmd.Parameters.AddWithValue("$flagged", card.IsFlagged ? 1 : 0);
        cmd.Parameters.AddWithValue("$attach", FlashcardSqlMap.Attachments(card.Attachments));
        cmd.Parameters.AddWithValue("$srcType", (object?)card.SourceInfo?.SourceType ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$srcId", (object?)card.SourceInfo?.SourceId ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$srcLabel", (object?)card.SourceInfo?.DisplayLabel ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$created", FlashcardSqlMap.Ts(card.CreatedAt == default ? now : card.CreatedAt));
        cmd.Parameters.AddWithValue("$updated", FlashcardSqlMap.Ts(now));
        cmd.Parameters.AddWithValue("$fact", (object?)card.FactId ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$key", (object?)card.LayoutKey ?? DBNull.Value);
    }

    private Flashcard ReadCard(SqliteDataReader reader, int offset)
    {
        var id = reader.GetString(offset + 0);
        var sourceType = FlashcardSqlMap.ReadStringN(reader, offset + 9);
        var sourceId = FlashcardSqlMap.ReadStringN(reader, offset + 10);
        var sourceLabel = FlashcardSqlMap.ReadStringN(reader, offset + 11);
        FlashcardSourceInfo? source = sourceType is not null && sourceId is not null
            ? new FlashcardSourceInfo(sourceType, sourceId, sourceLabel)
            : null;

        return new Flashcard(
            Id: id,
            DeckId: reader.GetString(offset + 1),
            Type: (FlashcardType)reader.GetInt32(offset + 2),
            Front: reader.GetString(offset + 3),
            Back: reader.GetString(offset + 4),
            Tags: FlashcardSqlMap.ReadTags(reader.GetString(offset + 5), _logger, $"card {id}"),
            State: (FlashcardCardState)reader.GetInt32(offset + 6),
            IsFlagged: reader.GetInt32(offset + 7) != 0,
            Attachments: FlashcardSqlMap.ReadAttachments(reader.GetString(offset + 8), _logger, $"card {id}"),
            SourceInfo: source,
            FrontBlocks: null,
            BackBlocks: null,
            CreatedAt: FlashcardSqlMap.ReadTs(reader, offset + 12),
            UpdatedAt: FlashcardSqlMap.ReadTs(reader, offset + 13),
            FactId: FlashcardSqlMap.ReadStringN(reader, offset + 14),
            LayoutKey: FlashcardSqlMap.ReadStringN(reader, offset + 15));
    }

    private static FlashcardSchedule ReadSchedule(SqliteDataReader reader, int offset) => new(
        CardId: reader.GetString(offset + 0),
        DueDate: FlashcardSqlMap.ReadTs(reader, offset + 1),
        Stability: FlashcardSqlMap.ReadDoubleN(reader, offset + 2),
        Difficulty: FlashcardSqlMap.ReadDoubleN(reader, offset + 3),
        Reps: reader.GetInt32(offset + 4),
        Lapses: reader.GetInt32(offset + 5),
        FsrsState: (FlashcardFsrsState)reader.GetInt32(offset + 6),
        LearningStepIndex: reader.GetInt32(offset + 7),
        LastReviewedAt: FlashcardSqlMap.ReadTsN(reader, offset + 8),
        BuriedUntil: FlashcardSqlMap.ReadTsN(reader, offset + 9),
        LastReviewUid: FlashcardSqlMap.ReadStringN(reader, offset + 10));
}
