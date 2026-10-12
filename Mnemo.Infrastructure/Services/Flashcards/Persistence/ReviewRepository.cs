using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Identity;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

public readonly record struct FlashcardRetentionSample(int Passed, int Total);

public interface IReviewRepository
{
    /// <summary>
    /// Appends a review row and returns its assigned autoincrement id (for exact undo). The row
    /// takes <see cref="FlashcardReviewLog.Uid"/> as given when set (the caller got it from
    /// <see cref="FreeUidAsync"/>), and otherwise a free derived one.
    /// </summary>
    Task<long> AppendAsync(SqliteConnection conn, SqliteTransaction tx, FlashcardReviewLog log, CancellationToken cancellationToken);

    /// <summary>
    /// Writes a review row back with the id it had, for a backup being restored. Falls back to
    /// appending under a fresh id when that id is already taken, so history is never dropped for
    /// the sake of a number nothing outside this table refers to. A review whose Uid is already
    /// stored is the same review and is skipped: nothing is appended and the stored row's id is
    /// returned. A derived id that is taken is stepped to a free one instead.
    /// </summary>
    Task<long> RestoreAsync(SqliteConnection conn, SqliteTransaction tx, FlashcardReviewLog log, CancellationToken cancellationToken);

    /// <summary>
    /// The id a review can be stored under: its own <see cref="FlashcardReviewLog.Uid"/>, or the
    /// derived one when it has none, and when another row already holds that, the derived id of
    /// the same answer a tick later, until one is free. Two identical answers are still two reviews.
    /// </summary>
    Task<string> FreeUidAsync(SqliteConnection conn, SqliteTransaction tx, FlashcardReviewLog log, CancellationToken cancellationToken);

    /// <summary>Removes a review row by id (undo path).</summary>
    Task<bool> DeleteAsync(SqliteConnection conn, SqliteTransaction tx, long reviewId, CancellationToken cancellationToken);

    /// <summary>Returns every row on purpose because the table has no trash column.</summary>
    Task<IReadOnlyList<FlashcardReviewLog>> ListAllForDeckAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken);

    Task DeleteForDeckAsync(SqliteConnection conn, SqliteTransaction tx, string deckId, CancellationToken cancellationToken);

    Task<int> CountForDeckAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken);

    Task<IReadOnlyList<FlashcardReviewLog>> ListForCardsAsync(
        SqliteConnection conn, IReadOnlyList<string> cardIds, CancellationToken cancellationToken);

    /// <remarks>Rows whose deck no longer exists are left out since nothing says which preset they used.</remarks>
    Task<IReadOnlyList<FlashcardReviewRow>> ListForPresetAsync(SqliteConnection conn, string presetId, CancellationToken cancellationToken);

    /// <summary>Passed means any grade except Again. Learning steps are left out.</summary>
    Task<FlashcardRetentionSample> GetRetentionSampleAsync(SqliteConnection conn, string deckId, DateTimeOffset since, CancellationToken cancellationToken);

    /// <remarks>Instants are passed because a study day starts at a local hour that moves with daylight saving.</remarks>
    Task<IReadOnlyList<FlashcardRetentionSample>> GetRetentionByWindowAsync(
        SqliteConnection conn, string deckId, IReadOnlyList<DateTimeOffset> boundaries, CancellationToken cancellationToken);
}

/// <inheritdoc />
public sealed class ReviewRepository : IReviewRepository
{
    public async Task<long> AppendAsync(SqliteConnection conn, SqliteTransaction tx, FlashcardReviewLog log, CancellationToken cancellationToken)
    {
        var uid = log.Uid ?? await FreeUidAsync(conn, tx, log, cancellationToken).ConfigureAwait(false);
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = """
            INSERT INTO FlashcardReviews
                (CardId, DeckId, SessionId, Grade, ReviewedAt, ElapsedDays, ScheduledDays, StabilityAfter, DifficultyAfter, StateBefore, StateAfter, Origin, Uid)
            VALUES ($card, $deck, $session, $grade, $at, $elapsed, $scheduled, $stab, $diff, $before, $state, $origin, $uid);
            SELECT last_insert_rowid();
            """;
        BindReview(cmd, log, uid);
        var id = await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false);
        return Convert.ToInt64(id);
    }

    public async Task<string> FreeUidAsync(SqliteConnection conn, SqliteTransaction tx, FlashcardReviewLog log, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT 1 FROM FlashcardReviews WHERE Uid = $uid LIMIT 1;";
        var uidParam = cmd.Parameters.Add("$uid", SqliteType.Text);
        for (var step = 0; ; step++)
        {
            var uid = step == 0 && log.Uid is not null
                ? log.Uid
                : ReviewUid.For(log.CardId, log.ReviewedAt.AddTicks(step), log.Grade, log.Origin);
            uidParam.Value = uid;
            if (await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) is null)
                return uid;
        }
    }

    private static void BindReview(SqliteCommand cmd, FlashcardReviewLog log, string uid)
    {
        cmd.Parameters.AddWithValue("$card", log.CardId);
        cmd.Parameters.AddWithValue("$deck", log.DeckId);
        cmd.Parameters.AddWithValue("$session", log.SessionId);
        cmd.Parameters.AddWithValue("$grade", (int)log.Grade);
        cmd.Parameters.AddWithValue("$at", FlashcardSqlMap.Ts(log.ReviewedAt));
        cmd.Parameters.AddWithValue("$elapsed", log.ElapsedDays);
        cmd.Parameters.AddWithValue("$scheduled", log.ScheduledDays);
        cmd.Parameters.AddWithValue("$stab", (object?)log.StabilityAfter ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$diff", (object?)log.DifficultyAfter ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$before", log.StateBefore is { } before ? (int)before : DBNull.Value);
        cmd.Parameters.AddWithValue("$state", (int)log.StateAfter);
        cmd.Parameters.AddWithValue("$origin", (int)log.Origin);
        cmd.Parameters.AddWithValue("$uid", uid);
    }

    public async Task<long> RestoreAsync(SqliteConnection conn, SqliteTransaction tx, FlashcardReviewLog log, CancellationToken cancellationToken)
    {
        string uid;
        if (log.Uid is { } packaged)
        {
            await using var exists = conn.CreateCommand();
            exists.Transaction = tx;
            exists.CommandText = "SELECT Id FROM FlashcardReviews WHERE Uid = $uid LIMIT 1;";
            exists.Parameters.AddWithValue("$uid", packaged);
            if (await exists.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) is { } existing)
                return Convert.ToInt64(existing);
            uid = packaged;
        }
        else
        {
            // A derived id that is taken belongs to a different review with the same answer.
            uid = await FreeUidAsync(conn, tx, log, cancellationToken).ConfigureAwait(false);
        }

        if (log.Id != FlashcardReviewLog.Unassigned)
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = """
                INSERT INTO FlashcardReviews
                    (Id, CardId, DeckId, SessionId, Grade, ReviewedAt, ElapsedDays, ScheduledDays, StabilityAfter, DifficultyAfter, StateBefore, StateAfter, Origin, Uid)
                VALUES ($id, $card, $deck, $session, $grade, $at, $elapsed, $scheduled, $stab, $diff, $before, $state, $origin, $uid)
                ON CONFLICT(Id) DO NOTHING;
                """;
            cmd.Parameters.AddWithValue("$id", log.Id);
            BindReview(cmd, log, uid);
            var rows = await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
            if (rows > 0)
                return log.Id;
        }

        return await AppendAsync(conn, tx, log with { Uid = uid }, cancellationToken).ConfigureAwait(false);
    }

    public async Task<IReadOnlyList<FlashcardReviewLog>> ListAllForDeckAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT Id, CardId, DeckId, SessionId, Grade, ReviewedAt, ElapsedDays, ScheduledDays,
                   StabilityAfter, DifficultyAfter, StateBefore, StateAfter, Origin, Uid
            FROM FlashcardReviews
            WHERE DeckId = $deck
            ORDER BY Id;
            """;
        cmd.Parameters.AddWithValue("$deck", deckId);
        var logs = new List<FlashcardReviewLog>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            logs.Add(new FlashcardReviewLog(
                Id: reader.GetInt64(0),
                CardId: reader.GetString(1),
                DeckId: reader.GetString(2),
                SessionId: reader.GetString(3),
                Grade: (FlashcardReviewGrade)reader.GetInt32(4),
                ReviewedAt: FlashcardSqlMap.ReadTs(reader, 5),
                ElapsedDays: reader.GetDouble(6),
                ScheduledDays: reader.GetDouble(7),
                StabilityAfter: FlashcardSqlMap.ReadDoubleN(reader, 8),
                DifficultyAfter: FlashcardSqlMap.ReadDoubleN(reader, 9),
                StateBefore: reader.IsDBNull(10) ? null : (FlashcardFsrsState)reader.GetInt32(10),
                StateAfter: (FlashcardFsrsState)reader.GetInt32(11),
                Origin: (FlashcardReviewOrigin)reader.GetInt32(12),
                Uid: FlashcardSqlMap.ReadStringN(reader, 13)));
        }

        return logs;
    }

    public async Task DeleteForDeckAsync(SqliteConnection conn, SqliteTransaction tx, string deckId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "DELETE FROM FlashcardReviews WHERE DeckId = $deck;";
        cmd.Parameters.AddWithValue("$deck", deckId);
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task<bool> DeleteAsync(SqliteConnection conn, SqliteTransaction tx, long reviewId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "DELETE FROM FlashcardReviews WHERE Id = $id;";
        cmd.Parameters.AddWithValue("$id", reviewId);
        var rows = await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        return rows > 0;
    }

    public async Task<int> CountForDeckAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = "SELECT COUNT(*) FROM FlashcardReviews WHERE DeckId = $deck;";
        cmd.Parameters.AddWithValue("$deck", deckId);
        return Convert.ToInt32(await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false));
    }

    public async Task<IReadOnlyList<FlashcardReviewLog>> ListForCardsAsync(
        SqliteConnection conn, IReadOnlyList<string> cardIds, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(cardIds);
        if (cardIds.Count == 0)
            return Array.Empty<FlashcardReviewLog>();

        await using var cmd = conn.CreateCommand();
        var names = new string[cardIds.Count];
        for (var i = 0; i < cardIds.Count; i++)
        {
            names[i] = "$c" + i.ToString(CultureInfo.InvariantCulture);
            cmd.Parameters.AddWithValue(names[i], cardIds[i]);
        }

        // Only the loop counter reaches the statement text. Every id is a parameter.
        cmd.CommandText = $"""
            SELECT r.Id, r.CardId, r.DeckId, r.SessionId, r.Grade, r.ReviewedAt, r.ElapsedDays,
                   r.ScheduledDays, r.StabilityAfter, r.DifficultyAfter, r.StateBefore, r.StateAfter, r.Origin, r.Uid
            FROM FlashcardReviews r
            JOIN FlashcardCards c ON c.Id = r.CardId AND c.TrashId IS NULL
            WHERE r.CardId IN ({string.Join(", ", names)})
            ORDER BY r.CardId, r.ReviewedAt, r.Id;
            """;

        var rows = new List<FlashcardReviewLog>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            rows.Add(new FlashcardReviewLog(
                reader.GetInt64(0),
                reader.GetString(1),
                reader.GetString(2),
                reader.GetString(3),
                (FlashcardReviewGrade)reader.GetInt32(4),
                FlashcardSqlMap.ReadTs(reader, 5),
                reader.GetDouble(6),
                reader.GetDouble(7),
                FlashcardSqlMap.ReadDoubleN(reader, 8),
                FlashcardSqlMap.ReadDoubleN(reader, 9),
                reader.IsDBNull(10) ? null : (FlashcardFsrsState)reader.GetInt32(10),
                (FlashcardFsrsState)reader.GetInt32(11),
                (FlashcardReviewOrigin)reader.GetInt32(12),
                FlashcardSqlMap.ReadStringN(reader, 13)));
        }

        return rows;
    }

    // Held decks and cards count because the weight fit learns from this history. Dropping rows on delete would move the scheduler parameters for every deck on the preset.
    public async Task<IReadOnlyList<FlashcardReviewRow>> ListForPresetAsync(SqliteConnection conn, string presetId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT r.Id, r.CardId, r.Grade, r.ReviewedAt, r.ElapsedDays, r.StateBefore, r.StateAfter
            FROM FlashcardReviews r
            JOIN FlashcardDecks d ON d.Id = r.DeckId
            WHERE d.PresetId = $preset
            ORDER BY r.CardId, r.ReviewedAt, r.Id;
            """;
        cmd.Parameters.AddWithValue("$preset", presetId);

        var rows = new List<FlashcardReviewRow>();
        // Rows arrive grouped by card so one string serves the whole run.
        var cardId = string.Empty;
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            var read = reader.GetString(1);
            if (!string.Equals(read, cardId, StringComparison.Ordinal))
                cardId = read;

            rows.Add(new FlashcardReviewRow(
                reader.GetInt64(0),
                cardId,
                (FlashcardReviewGrade)reader.GetInt32(2),
                FlashcardSqlMap.ReadTs(reader, 3),
                reader.GetDouble(4),
                reader.IsDBNull(5) ? null : (FlashcardFsrsState)reader.GetInt32(5),
                (FlashcardFsrsState)reader.GetInt32(6)));
        }

        return rows;
    }

    public async Task<FlashcardRetentionSample> GetRetentionSampleAsync(SqliteConnection conn, string deckId, DateTimeOffset since, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        // StateAfter 1 is Learning. Those rows are excluded so learning steps do not dilute retention.
        cmd.CommandText = """
            SELECT
                SUM(CASE WHEN Grade <> 1 THEN 1 ELSE 0 END),
                COUNT(*)
            FROM FlashcardReviews
            WHERE DeckId = $deck AND ReviewedAt >= $since AND StateAfter <> 1;
            """;
        cmd.Parameters.AddWithValue("$deck", deckId);
        cmd.Parameters.AddWithValue("$since", FlashcardSqlMap.Ts(since));
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        if (!await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            return new FlashcardRetentionSample(0, 0);
        var passed = reader.IsDBNull(0) ? 0 : reader.GetInt32(0);
        var total = reader.GetInt32(1);
        return new FlashcardRetentionSample(passed, total);
    }

    public async Task<IReadOnlyList<FlashcardRetentionSample>> GetRetentionByWindowAsync(
        SqliteConnection conn, string deckId, IReadOnlyList<DateTimeOffset> boundaries, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(boundaries);
        var windows = boundaries.Count - 1;
        if (windows <= 0)
            return Array.Empty<FlashcardRetentionSample>();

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

        // ReviewedAt is stored as UTC text so a string comparison against a bound matches the instants.
        cmd.CommandText = $"""
            WITH windows(Idx, Start, Stop) AS (VALUES {values})
            SELECT w.Idx,
                   SUM(CASE WHEN r.Grade <> 1 THEN 1 ELSE 0 END),
                   COUNT(*)
            FROM windows w
            JOIN FlashcardReviews r ON r.ReviewedAt >= w.Start AND r.ReviewedAt < w.Stop
            WHERE r.DeckId = $deck AND r.StateAfter <> 1
            GROUP BY w.Idx;
            """;
        cmd.Parameters.AddWithValue("$deck", deckId);

        var samples = new FlashcardRetentionSample[windows];
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            var idx = reader.GetInt32(0);
            if (idx >= 0 && idx < windows)
                samples[idx] = new FlashcardRetentionSample(reader.IsDBNull(1) ? 0 : reader.GetInt32(1), reader.GetInt32(2));
        }
        return samples;
    }
}
