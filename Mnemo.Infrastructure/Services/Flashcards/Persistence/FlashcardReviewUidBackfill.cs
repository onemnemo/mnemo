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
/// Gives every review without an id its derived one and then points each schedule at the review that last moved it.
/// </summary>
/// <remarks>
/// Runs on every open because an older build can add reviews without an id. It costs one index lookup when there is
/// nothing to do.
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

        // The id is taken when two reviews of one card have the same time, grade and origin. The later row moves on
        // one tick at a time until its id is free. The result depends on the content of the rows and not on local row
        // ids.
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

        // Read once. No index has this order and every read would sort all rows that still have no id.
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

        // The ids land all over their index. With many reviews it is far larger than the default page cache.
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

    // A schedule belongs to the review with the same time. The stored text is equal because the same formatter wrote
    // both. A card whose newest review is not in the log keeps null. An imported schedule is one example.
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
