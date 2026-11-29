using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

/// <summary>The Date key is frozen at review time by the caller and never rewritten.</summary>
public interface IDailyStatsRepository
{
    Task<FlashcardDailyStat> GetAsync(SqliteConnection conn, string deckId, string localDay, CancellationToken cancellationToken);

    /// <summary>Includes trashed decks because they still count.</summary>
    Task<FlashcardDailyStat> SumForDayAsync(SqliteConnection conn, string localDay, CancellationToken cancellationToken);

    Task<FlashcardDailyStat> SumOrphansForDayAsync(SqliteConnection conn, string localDay, CancellationToken cancellationToken);

    /// <summary>The floor stops a replayed undo from taking the count negative and inflating tomorrow's budget.</summary>
    Task IncrementAsync(SqliteConnection conn, SqliteTransaction tx, string deckId, string localDay, int newDelta, int reviewsDelta, CancellationToken cancellationToken);

    /// <summary>This table has no trash column. A backup keeps the whole history.</summary>
    Task<IReadOnlyList<FlashcardDailyStat>> ListAllForDeckAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken);

    /// <summary>Writes absolute values that replace the stored day. A restore puts a recorded day back.</summary>
    Task RestoreAsync(SqliteConnection conn, SqliteTransaction tx, FlashcardDailyStat stat, CancellationToken cancellationToken);

    Task DeleteForDeckAsync(SqliteConnection conn, SqliteTransaction tx, string deckId, CancellationToken cancellationToken);
}

/// <inheritdoc />
public sealed class DailyStatsRepository : IDailyStatsRepository
{
    public async Task<FlashcardDailyStat> GetAsync(SqliteConnection conn, string deckId, string localDay, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = "SELECT NewIntroduced, ReviewsDone FROM FlashcardDailyStats WHERE DeckId = $deck AND Date = $day LIMIT 1;";
        cmd.Parameters.AddWithValue("$deck", deckId);
        cmd.Parameters.AddWithValue("$day", localDay);
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        if (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            return new FlashcardDailyStat(deckId, localDay, reader.GetInt32(0), reader.GetInt32(1));
        return new FlashcardDailyStat(deckId, localDay, 0, 0);
    }

    public async Task<FlashcardDailyStat> SumForDayAsync(SqliteConnection conn, string localDay, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = "SELECT COALESCE(SUM(NewIntroduced), 0), COALESCE(SUM(ReviewsDone), 0) FROM FlashcardDailyStats WHERE Date = $day;";
        cmd.Parameters.AddWithValue("$day", localDay);
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        await reader.ReadAsync(cancellationToken).ConfigureAwait(false);
        return new FlashcardDailyStat("", localDay, reader.GetInt32(0), reader.GetInt32(1));
    }

    public async Task<FlashcardDailyStat> SumOrphansForDayAsync(SqliteConnection conn, string localDay, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT COALESCE(SUM(NewIntroduced), 0), COALESCE(SUM(ReviewsDone), 0)
            FROM FlashcardDailyStats
            WHERE Date = $day AND DeckId NOT IN (SELECT Id FROM FlashcardDecks);
            """;
        cmd.Parameters.AddWithValue("$day", localDay);
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        await reader.ReadAsync(cancellationToken).ConfigureAwait(false);
        return new FlashcardDailyStat("", localDay, reader.GetInt32(0), reader.GetInt32(1));
    }

    public async Task IncrementAsync(SqliteConnection conn, SqliteTransaction tx, string deckId, string localDay, int newDelta, int reviewsDelta, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = """
            INSERT INTO FlashcardDailyStats (DeckId, Date, NewIntroduced, ReviewsDone)
            VALUES ($deck, $day, MAX(0, $new), MAX(0, $reviews))
            ON CONFLICT(DeckId, Date) DO UPDATE SET
                NewIntroduced = MAX(0, NewIntroduced + $new),
                ReviewsDone   = MAX(0, ReviewsDone + $reviews);
            """;
        cmd.Parameters.AddWithValue("$deck", deckId);
        cmd.Parameters.AddWithValue("$day", localDay);
        cmd.Parameters.AddWithValue("$new", newDelta);
        cmd.Parameters.AddWithValue("$reviews", reviewsDelta);
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task<IReadOnlyList<FlashcardDailyStat>> ListAllForDeckAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = "SELECT Date, NewIntroduced, ReviewsDone FROM FlashcardDailyStats WHERE DeckId = $deck ORDER BY Date;";
        cmd.Parameters.AddWithValue("$deck", deckId);
        var stats = new List<FlashcardDailyStat>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            stats.Add(new FlashcardDailyStat(deckId, reader.GetString(0), reader.GetInt32(1), reader.GetInt32(2)));
        return stats;
    }

    public async Task RestoreAsync(SqliteConnection conn, SqliteTransaction tx, FlashcardDailyStat stat, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = """
            INSERT INTO FlashcardDailyStats (DeckId, Date, NewIntroduced, ReviewsDone)
            VALUES ($deck, $day, $new, $reviews)
            ON CONFLICT(DeckId, Date) DO UPDATE SET
                NewIntroduced = $new,
                ReviewsDone   = $reviews;
            """;
        cmd.Parameters.AddWithValue("$deck", stat.DeckId);
        cmd.Parameters.AddWithValue("$day", stat.Date);
        cmd.Parameters.AddWithValue("$new", Math.Max(0, stat.NewIntroduced));
        cmd.Parameters.AddWithValue("$reviews", Math.Max(0, stat.ReviewsDone));
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task DeleteForDeckAsync(SqliteConnection conn, SqliteTransaction tx, string deckId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "DELETE FROM FlashcardDailyStats WHERE DeckId = $deck;";
        cmd.Parameters.AddWithValue("$deck", deckId);
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }
}
