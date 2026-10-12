using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Identity;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

/// <summary>
/// Gives every review without an id its derived one, then points each schedule at the review it
/// last moved for.
/// </summary>
/// <remarks>
/// Also runs on every open, because an older build can append reviews without an id. It is one index
/// probe when there is nothing to do.
/// </remarks>
internal static class FlashcardReviewUidBackfill
{
    public static Task ApplyAsync(FlashcardMigrationContext context) =>
        RunAsync(context.Connection, context.Transaction, context.CancellationToken);

    /// <summary>Whether any review is still waiting for an id.</summary>
    public static async Task<bool> NeedsRunAsync(SqliteConnection conn, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = "SELECT 1 FROM FlashcardReviews WHERE Uid IS NULL LIMIT 1;";
        return await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) is not null;
    }

    public static async Task RunAsync(SqliteConnection conn, SqliteTransaction tx, CancellationToken cancellationToken)
    {
        if (await MintMissingAsync(conn, tx, cancellationToken).ConfigureAwait(false) > 0)
            await RelinkSchedulesAsync(conn, tx, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<int> MintMissingAsync(SqliteConnection conn, SqliteTransaction tx, CancellationToken cancellationToken)
    {
        await using var select = conn.CreateCommand();
        select.Transaction = tx;
        select.CommandText = """
            SELECT Id, CardId, ReviewedAt, Grade, Origin FROM FlashcardReviews WHERE Uid IS NULL
            ORDER BY CardId, ReviewedAt, Grade, Origin, SessionId, StateBefore, StateAfter,
                     StabilityAfter, DifficultyAfter, ElapsedDays, ScheduledDays, DeckId, Id;
            """;

        // An id some other row already holds means two reviews of one card share a timestamp, a
        // grade and an origin. The later row steps a tick forward until it finds a free one, so
        // the outcome depends on the rows' content and not on local row ids.
        await using var update = conn.CreateCommand();
        update.Transaction = tx;
        update.CommandText = """
            UPDATE FlashcardReviews SET Uid = $uid
            WHERE Id = $id AND Uid IS NULL
              AND NOT EXISTS (SELECT 1 FROM FlashcardReviews WHERE Uid = $uid);
            """;
        var uidParam = update.Parameters.Add("$uid", SqliteType.Text);
        var idParam = update.Parameters.Add("$id", SqliteType.Integer);
        update.Prepare();

        // Read once, since no index serves the order and every read sorts all the rows still without an id.
        var rows = new List<(long Id, string CardId, DateTimeOffset At, FlashcardReviewGrade Grade, FlashcardReviewOrigin Origin)>();
        await using (var reader = await select.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false))
        {
            while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            {
                rows.Add((
                    reader.GetInt64(0),
                    reader.GetString(1),
                    FlashcardSqlMap.ReadTs(reader, 2),
                    (FlashcardReviewGrade)reader.GetInt32(3),
                    (FlashcardReviewOrigin)reader.GetInt32(4)));
            }
        }

        if (rows.Count == 0)
            return 0;

        // The ids land all over their index, which with many reviews is far larger than the default page cache.
        await SqliteCommands.ExecuteAsync(conn, "PRAGMA cache_size=-65536;", cancellationToken).ConfigureAwait(false);
        try
        {
            foreach (var (id, cardId, at, grade, origin) in rows)
            {
                idParam.Value = id;
                for (var step = 0; ; step++)
                {
                    uidParam.Value = ReviewUid.For(cardId, at.AddTicks(step), grade, origin);
                    if (await update.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false) > 0)
                        break;
                }
            }
        }
        finally
        {
            await SqliteCommands.ExecuteAsync(conn, "PRAGMA cache_size=-2000;", CancellationToken.None).ConfigureAwait(false);
        }

        return rows.Count;
    }

    // A schedule names the review whose timestamp it carries. Both sides were written by the same
    // formatter, so the stored text compares equal. Cards whose newest review is not in the log
    // (an imported schedule) have no match and keep a null.
    private static async Task RelinkSchedulesAsync(SqliteConnection conn, SqliteTransaction tx, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = """
            UPDATE FlashcardScheduling
            SET LastReviewUid = (
                SELECT r.Uid FROM FlashcardReviews r
                WHERE r.CardId = FlashcardScheduling.CardId AND r.ReviewedAt = FlashcardScheduling.LastReviewedAt
                ORDER BY r.Id DESC LIMIT 1)
            WHERE LastReviewedAt IS NOT NULL
              AND EXISTS (
                SELECT 1 FROM FlashcardReviews r
                WHERE r.CardId = FlashcardScheduling.CardId AND r.ReviewedAt = FlashcardScheduling.LastReviewedAt)
              AND LastReviewUid IS NOT (
                SELECT r.Uid FROM FlashcardReviews r
                WHERE r.CardId = FlashcardScheduling.CardId AND r.ReviewedAt = FlashcardScheduling.LastReviewedAt
                ORDER BY r.Id DESC LIMIT 1);
            """;
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }
}
