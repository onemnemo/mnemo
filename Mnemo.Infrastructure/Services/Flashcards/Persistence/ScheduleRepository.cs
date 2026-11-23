using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

/// <summary>Row-level access to <c>FlashcardScheduling</c> (FSRS state, 1:1 with a card).</summary>
public interface IScheduleRepository
{
    Task<FlashcardSchedule?> GetAsync(SqliteConnection conn, string cardId, CancellationToken cancellationToken);
    Task UpsertAsync(SqliteConnection conn, SqliteTransaction tx, FlashcardSchedule schedule, CancellationToken cancellationToken);

    /// <summary>
    /// Holds cards back until <paramref name="until"/>, or lets them straight back in when it is null.
    /// Burying is per card rather than per material so a fact can have one card in the queue and the
    /// rest waiting.
    /// </summary>
    Task SetBuriedAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyList<string> cardIds, DateTimeOffset? until, CancellationToken cancellationToken);

    /// <summary>
    /// Holds back the cards among <paramref name="cardIds"/> that are not already on hold at
    /// <paramref name="now"/>, and reports which ones it held. A hold that is still standing is
    /// left as it is, so a caller can later lift exactly the holds it placed and no others.
    /// </summary>
    Task<IReadOnlyList<string>> HoldAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyList<string> cardIds, DateTimeOffset now, DateTimeOffset until, CancellationToken cancellationToken);

    /// <summary>
    /// Raw new/learning/due bucket counts for a deck's active cards at <paramref name="now"/>, before
    /// any daily-cap logic (which the study service applies). New cards are counted regardless of due date.
    /// Buried cards are left out of every bucket, so the banner promises what the session will show.
    /// </summary>
    Task<FlashcardDueCounts> GetRawDueCountsAsync(SqliteConnection conn, string deckId, DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>
    /// How many scheduled cards fall inside each of the windows described by
    /// <paramref name="boundaries"/>, across every deck. Window i runs from boundaries[i] up to
    /// boundaries[i + 1], so N + 1 boundaries describe N windows and the result holds one count
    /// per window, in order.
    /// </summary>
    /// <remarks>
    /// The caller passes instants rather than a day to group by, because a study day starts at a
    /// local hour whose offset from UTC moves with daylight saving. That cannot be recovered from
    /// the stored timestamps in SQL, but the caller knows the calendar and can say exactly where
    /// each day begins.
    ///
    /// New cards are excluded: their due date is an artefact of when the row was created, not a
    /// plan to show them, so counting them would put a spike on whichever day a deck was imported.
    /// </remarks>
    Task<IReadOnlyList<int>> GetScheduledCountsByWindowAsync(
        SqliteConnection conn, IReadOnlyList<DateTimeOffset> boundaries, CancellationToken cancellationToken);

    /// <summary>
    /// The windows of <see cref="GetScheduledCountsByWindowAsync"/> per deck. A deck with nothing scheduled has no entry.
    /// With <paramref name="notBuriedAt"/> set, cards held back at that instant are left out, as a session leaves them out.
    /// </summary>
    Task<IReadOnlyDictionary<string, int[]>> GetScheduledCountsByDeckWindowAsync(
        SqliteConnection conn, IReadOnlyList<DateTimeOffset> boundaries, DateTimeOffset? notBuriedAt, CancellationToken cancellationToken);

    /// <summary>
    /// A deck's new queue in the order a session would draw it: every active new card by due date
    /// and then id, before the daily cap and the burying, which the session applies on top. A
    /// new card's due date is only an order, which is what makes the queue something a
    /// reposition can rewrite.
    /// </summary>
    Task<IReadOnlyList<FlashcardQueueEntry>> ListNewQueueAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken);

    /// <summary>How many cards <see cref="ListNewQueueAsync"/> would return, without reading them.</summary>
    Task<int> CountNewQueueAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken);

    /// <summary>Rewrites the due date of each named card and nothing else about it.</summary>
    Task SetDueDatesAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyList<FlashcardQueueEntry> entries, CancellationToken cancellationToken);
}

/// <summary>One card's place in a new queue: its id and the due date that orders it.</summary>
public readonly record struct FlashcardQueueEntry(string CardId, DateTimeOffset DueDate);

/// <inheritdoc />
public sealed class ScheduleRepository : IScheduleRepository
{
    public async Task<FlashcardSchedule?> GetAsync(SqliteConnection conn, string cardId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT CardId, DueDate, Stability, Difficulty, Reps, Lapses, FsrsState, LearningStepIndex, LastReviewedAt, BuriedUntil
            FROM FlashcardScheduling WHERE CardId = $id LIMIT 1;
            """;
        cmd.Parameters.AddWithValue("$id", cardId);
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        return await reader.ReadAsync(cancellationToken).ConfigureAwait(false) ? Read(reader) : null;
    }

    public async Task UpsertAsync(SqliteConnection conn, SqliteTransaction tx, FlashcardSchedule schedule, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = """
            INSERT INTO FlashcardScheduling
                (CardId, DueDate, Stability, Difficulty, Reps, Lapses, FsrsState, LearningStepIndex, LastReviewedAt, BuriedUntil)
            VALUES ($id, $due, $stab, $diff, $reps, $lapses, $state, $step, $last, $buried)
            ON CONFLICT(CardId) DO UPDATE SET
                DueDate = $due, Stability = $stab, Difficulty = $diff, Reps = $reps, Lapses = $lapses,
                FsrsState = $state, LearningStepIndex = $step, LastReviewedAt = $last, BuriedUntil = $buried;
            """;
        cmd.Parameters.AddWithValue("$id", schedule.CardId);
        cmd.Parameters.AddWithValue("$due", FlashcardSqlMap.Ts(schedule.DueDate));
        cmd.Parameters.AddWithValue("$stab", (object?)schedule.Stability ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$diff", (object?)schedule.Difficulty ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$reps", schedule.Reps);
        cmd.Parameters.AddWithValue("$lapses", schedule.Lapses);
        cmd.Parameters.AddWithValue("$state", (int)schedule.FsrsState);
        cmd.Parameters.AddWithValue("$step", schedule.LearningStepIndex);
        cmd.Parameters.AddWithValue("$last", (object?)FlashcardSqlMap.TsN(schedule.LastReviewedAt) ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$buried", (object?)FlashcardSqlMap.TsN(schedule.BuriedUntil) ?? DBNull.Value);
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task SetBuriedAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyList<string> cardIds, DateTimeOffset? until, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(cardIds);
        if (cardIds.Count == 0)
            return;

        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        var names = new string[cardIds.Count];
        for (var i = 0; i < cardIds.Count; i++)
        {
            names[i] = "$c" + i.ToString(CultureInfo.InvariantCulture);
            cmd.Parameters.AddWithValue(names[i], cardIds[i]);
        }
        cmd.CommandText = $"UPDATE FlashcardScheduling SET BuriedUntil = $until WHERE CardId IN ({string.Join(", ", names)});";
        cmd.Parameters.AddWithValue("$until", (object?)FlashcardSqlMap.TsN(until) ?? DBNull.Value);
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task<IReadOnlyList<string>> HoldAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyList<string> cardIds, DateTimeOffset now, DateTimeOffset until, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(cardIds);
        if (cardIds.Count == 0)
            return Array.Empty<string>();

        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        var names = new string[cardIds.Count];
        for (var i = 0; i < cardIds.Count; i++)
        {
            names[i] = "$c" + i.ToString(CultureInfo.InvariantCulture);
            cmd.Parameters.AddWithValue(names[i], cardIds[i]);
        }
        cmd.CommandText = $"""
            UPDATE FlashcardScheduling SET BuriedUntil = $until
            WHERE CardId IN ({string.Join(", ", names)}) AND (BuriedUntil IS NULL OR BuriedUntil <= $now)
            RETURNING CardId;
            """;
        cmd.Parameters.AddWithValue("$until", FlashcardSqlMap.Ts(until));
        cmd.Parameters.AddWithValue("$now", FlashcardSqlMap.Ts(now));

        var held = new List<string>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            held.Add(reader.GetString(0));
        return held;
    }

    public async Task<FlashcardDueCounts> GetRawDueCountsAsync(SqliteConnection conn, string deckId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT
                SUM(CASE WHEN s.FsrsState = 0 THEN 1 ELSE 0 END),
                SUM(CASE WHEN s.FsrsState IN (1, 3) AND s.DueDate <= $now THEN 1 ELSE 0 END),
                SUM(CASE WHEN s.FsrsState = 2 AND s.DueDate <= $now THEN 1 ELSE 0 END)
            FROM FlashcardScheduling s
            JOIN FlashcardCards c ON c.Id = s.CardId
            WHERE c.DeckId = $deck AND c.State = 0 AND c.TrashId IS NULL
              AND (s.BuriedUntil IS NULL OR s.BuriedUntil <= $now);
            """;
        cmd.Parameters.AddWithValue("$deck", deckId);
        cmd.Parameters.AddWithValue("$now", FlashcardSqlMap.Ts(now));
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        if (!await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            return FlashcardDueCounts.Empty;
        var newCount = reader.IsDBNull(0) ? 0 : reader.GetInt32(0);
        var learning = reader.IsDBNull(1) ? 0 : reader.GetInt32(1);
        var due = reader.IsDBNull(2) ? 0 : reader.GetInt32(2);
        return new FlashcardDueCounts(newCount, learning, due);
    }

    public async Task<IReadOnlyList<int>> GetScheduledCountsByWindowAsync(
        SqliteConnection conn, IReadOnlyList<DateTimeOffset> boundaries, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(boundaries);
        var windows = boundaries.Count - 1;
        if (windows <= 0)
            return Array.Empty<int>();

        await using var cmd = conn.CreateCommand();
        var values = new StringBuilder();
        for (var i = 0; i < windows; i++)
        {
            if (i > 0)
                values.Append(", ");
            values.Append(CultureInfo.InvariantCulture, $"({i}, $s{i}, $e{i})");
            cmd.Parameters.AddWithValue($"$s{i}", FlashcardSqlMap.Ts(boundaries[i]));
            cmd.Parameters.AddWithValue($"$e{i}", FlashcardSqlMap.Ts(boundaries[i + 1]));
        }

        // Timestamps are written by FlashcardSqlMap.Ts, which normalises to UTC, so comparing the
        // stored text against a bound is the same as comparing the instants. Counting stays in the
        // database, and the range predicate still reaches IX_Sched_Due. Only the loop counter goes
        // into the statement text; the bounds themselves are parameters.
        cmd.CommandText = $"""
            WITH windows(Idx, Start, Stop) AS (VALUES {values})
            SELECT w.Idx, COUNT(*)
            FROM windows w
            JOIN FlashcardScheduling s ON s.DueDate >= w.Start AND s.DueDate < w.Stop
            JOIN FlashcardCards c ON c.Id = s.CardId
            WHERE c.State = 0 AND c.TrashId IS NULL AND s.FsrsState <> 0
            GROUP BY w.Idx;
            """;

        var counts = new int[windows];
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            var idx = reader.GetInt32(0);
            if (idx >= 0 && idx < windows)
                counts[idx] = reader.GetInt32(1);
        }
        return counts;
    }

    public async Task<IReadOnlyDictionary<string, int[]>> GetScheduledCountsByDeckWindowAsync(
        SqliteConnection conn, IReadOnlyList<DateTimeOffset> boundaries, DateTimeOffset? notBuriedAt, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(boundaries);
        var windows = boundaries.Count - 1;
        var byDeck = new Dictionary<string, int[]>(StringComparer.Ordinal);
        if (windows <= 0)
            return byDeck;

        await using var cmd = conn.CreateCommand();
        var values = new StringBuilder();
        for (var i = 0; i < windows; i++)
        {
            if (i > 0)
                values.Append(", ");
            values.Append(CultureInfo.InvariantCulture, $"({i}, $s{i}, $e{i})");
            cmd.Parameters.AddWithValue($"$s{i}", FlashcardSqlMap.Ts(boundaries[i]));
            cmd.Parameters.AddWithValue($"$e{i}", FlashcardSqlMap.Ts(boundaries[i + 1]));
        }

        var unburied = notBuriedAt is null ? "" : " AND (s.BuriedUntil IS NULL OR s.BuriedUntil <= $unburied)";
        cmd.CommandText = $"""
            WITH windows(Idx, Start, Stop) AS (VALUES {values})
            SELECT w.Idx, c.DeckId, COUNT(*)
            FROM windows w
            JOIN FlashcardScheduling s ON s.DueDate >= w.Start AND s.DueDate < w.Stop
            JOIN FlashcardCards c ON c.Id = s.CardId
            WHERE c.State = 0 AND c.TrashId IS NULL AND s.FsrsState <> 0{unburied}
            GROUP BY w.Idx, c.DeckId;
            """;
        if (notBuriedAt is not null)
            cmd.Parameters.AddWithValue("$unburied", FlashcardSqlMap.Ts(notBuriedAt.Value));

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            var idx = reader.GetInt32(0);
            if (idx < 0 || idx >= windows)
                continue;
            var deckId = reader.GetString(1);
            if (!byDeck.TryGetValue(deckId, out var counts))
                byDeck[deckId] = counts = new int[windows];
            counts[idx] = reader.GetInt32(2);
        }
        return byDeck;
    }

    public async Task<IReadOnlyList<FlashcardQueueEntry>> ListNewQueueAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = $"""
            SELECT s.CardId, s.DueDate
            FROM FlashcardScheduling s
            JOIN FlashcardCards c ON c.Id = s.CardId
            {NewQueueWhere}
            ORDER BY s.DueDate, c.Id;
            """;
        cmd.Parameters.AddWithValue("$deck", deckId);

        var list = new List<FlashcardQueueEntry>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            list.Add(new FlashcardQueueEntry(reader.GetString(0), FlashcardSqlMap.ReadTs(reader, 1)));
        return list;
    }

    public async Task<int> CountNewQueueAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = $"""
            SELECT COUNT(*)
            FROM FlashcardScheduling s
            JOIN FlashcardCards c ON c.Id = s.CardId
            {NewQueueWhere};
            """;
        cmd.Parameters.AddWithValue("$deck", deckId);
        var count = await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false);
        return Convert.ToInt32(count, CultureInfo.InvariantCulture);
    }

    /// <summary>The membership the study queue's new band reads, before the daily cap and the burying.</summary>
    private const string NewQueueWhere = "WHERE c.DeckId = $deck AND c.State = 0 AND c.TrashId IS NULL AND s.FsrsState = 0";

    public async Task SetDueDatesAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyList<FlashcardQueueEntry> entries, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(entries);
        if (entries.Count == 0)
            return;

        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "UPDATE FlashcardScheduling SET DueDate = $due WHERE CardId = $id;";
        var due = cmd.Parameters.Add("$due", SqliteType.Text);
        var id = cmd.Parameters.Add("$id", SqliteType.Text);
        foreach (var entry in entries)
        {
            due.Value = FlashcardSqlMap.Ts(entry.DueDate);
            id.Value = entry.CardId;
            await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }
    }

    private static FlashcardSchedule Read(SqliteDataReader reader) => new(
        CardId: reader.GetString(0),
        DueDate: FlashcardSqlMap.ReadTs(reader, 1),
        Stability: FlashcardSqlMap.ReadDoubleN(reader, 2),
        Difficulty: FlashcardSqlMap.ReadDoubleN(reader, 3),
        Reps: reader.GetInt32(4),
        Lapses: reader.GetInt32(5),
        FsrsState: (FlashcardFsrsState)reader.GetInt32(6),
        LearningStepIndex: reader.GetInt32(7),
        LastReviewedAt: FlashcardSqlMap.ReadTsN(reader, 8),
        BuriedUntil: FlashcardSqlMap.ReadTsN(reader, 9));
}
