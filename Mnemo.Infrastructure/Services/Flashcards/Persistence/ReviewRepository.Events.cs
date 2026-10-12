using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Identity;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

public sealed partial class ReviewRepository
{
    private const string EventColumns = """
        CardId, DeckId, SessionId, Kind, At, ParamsId, TzId, TzOffsetMinutes,
        BeforeState, BeforeDue, BeforeStability, BeforeDifficulty, BeforeReps, BeforeLapses, BeforeStep, BeforeLastReviewedAt, BeforeBuriedUntil,
        AfterState, AfterDue, AfterStability, AfterDifficulty, AfterReps, AfterLapses, AfterStep, AfterLastReviewedAt, AfterBuriedUntil, Uid
        """;

    private const string EventValues = """
        $card, $deck, $session, $kind, $at, $params, $tz, $tzoff,
        $bState, $bDue, $bStab, $bDiff, $bReps, $bLapses, $bStep, $bLast, $bBuried,
        $aState, $aDue, $aStab, $aDiff, $aReps, $aLapses, $aStep, $aLast, $aBuried, $uid
        """;

    public async Task<long> AppendEventAsync(SqliteConnection conn, SqliteTransaction tx, FlashcardReviewEvent reviewEvent, CancellationToken cancellationToken)
    {
        var uid = reviewEvent.Uid ?? await FreeEventUidAsync(conn, tx, reviewEvent, cancellationToken).ConfigureAwait(false);
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = $"INSERT INTO FlashcardReviewEvents ({EventColumns}) VALUES ({EventValues}); SELECT last_insert_rowid();";
        BindEvent(cmd, reviewEvent, uid);
        return Convert.ToInt64(await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false));
    }

    public async Task<long> RestoreEventAsync(SqliteConnection conn, SqliteTransaction tx, FlashcardReviewEvent reviewEvent, CancellationToken cancellationToken)
    {
        string uid;
        if (reviewEvent.Uid is { } packaged)
        {
            await using var exists = conn.CreateCommand();
            exists.Transaction = tx;
            exists.CommandText = "SELECT Id FROM FlashcardReviewEvents WHERE Uid = $uid LIMIT 1;";
            exists.Parameters.AddWithValue("$uid", packaged);
            if (await exists.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) is { } existing)
                return Convert.ToInt64(existing);
            uid = packaged;
        }
        else
        {
            uid = await FreeEventUidAsync(conn, tx, reviewEvent, cancellationToken).ConfigureAwait(false);
        }

        if (reviewEvent.Id != FlashcardReviewEvent.Unassigned)
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = $"INSERT INTO FlashcardReviewEvents (Id, {EventColumns}) VALUES ($id, {EventValues}) ON CONFLICT(Id) DO NOTHING;";
            cmd.Parameters.AddWithValue("$id", reviewEvent.Id);
            BindEvent(cmd, reviewEvent, uid);
            if (await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false) > 0)
                return reviewEvent.Id;
        }

        return await AppendEventAsync(conn, tx, reviewEvent with { Uid = uid }, cancellationToken).ConfigureAwait(false);
    }

    public async Task<string> FreeEventUidAsync(SqliteConnection conn, SqliteTransaction tx, FlashcardReviewEvent reviewEvent, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT 1 FROM FlashcardReviewEvents WHERE Uid = $uid LIMIT 1;";
        var uidParam = cmd.Parameters.Add("$uid", SqliteType.Text);
        for (var step = 0; ; step++)
        {
            var uid = step == 0 && reviewEvent.Uid is not null
                ? reviewEvent.Uid
                : ReviewEventUid.For(reviewEvent.CardId, reviewEvent.At.AddTicks(step), reviewEvent.Kind);
            uidParam.Value = uid;
            if (await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) is null)
                return uid;
        }
    }

    public async Task<IReadOnlyList<FlashcardReviewEvent>> ListEventsForDeckAsync(SqliteConnection conn, string deckId, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = $"SELECT Id, {EventColumns} FROM FlashcardReviewEvents WHERE DeckId = $deck ORDER BY At, Id;";
        cmd.Parameters.AddWithValue("$deck", deckId);
        var events = new List<FlashcardReviewEvent>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            events.Add(new FlashcardReviewEvent(
                Id: reader.GetInt64(0),
                CardId: reader.GetString(1),
                DeckId: reader.GetString(2),
                SessionId: reader.GetString(3),
                Kind: (FlashcardReviewEventKind)reader.GetInt32(4),
                At: FlashcardSqlMap.ReadTs(reader, 5),
                Before: ReadImage(reader, 9),
                After: ReadImage(reader, 18),
                Uid: FlashcardSqlMap.ReadStringN(reader, 27),
                ParamsId: FlashcardSqlMap.ReadStringN(reader, 6),
                TzId: FlashcardSqlMap.ReadStringN(reader, 7),
                TzOffsetMinutes: reader.IsDBNull(8) ? null : reader.GetInt32(8)));
        }

        return events;
    }

    private static FlashcardScheduleImage ReadImage(SqliteDataReader reader, int first) => new(
        State: (FlashcardFsrsState)reader.GetInt32(first),
        DueDate: FlashcardSqlMap.ReadTs(reader, first + 1),
        Stability: FlashcardSqlMap.ReadDoubleN(reader, first + 2),
        Difficulty: FlashcardSqlMap.ReadDoubleN(reader, first + 3),
        Reps: reader.GetInt32(first + 4),
        Lapses: reader.GetInt32(first + 5),
        LearningStepIndex: reader.GetInt32(first + 6),
        LastReviewedAt: FlashcardSqlMap.ReadTsN(reader, first + 7),
        BuriedUntil: FlashcardSqlMap.ReadTsN(reader, first + 8));

    private static void BindEvent(SqliteCommand cmd, FlashcardReviewEvent e, string uid)
    {
        cmd.Parameters.AddWithValue("$card", e.CardId);
        cmd.Parameters.AddWithValue("$deck", e.DeckId);
        cmd.Parameters.AddWithValue("$session", e.SessionId);
        cmd.Parameters.AddWithValue("$kind", (int)e.Kind);
        cmd.Parameters.AddWithValue("$at", FlashcardSqlMap.Ts(e.At));
        cmd.Parameters.AddWithValue("$params", (object?)e.ParamsId ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$tz", (object?)e.TzId ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$tzoff", e.TzOffsetMinutes is { } offset ? offset : DBNull.Value);
        cmd.Parameters.AddWithValue("$uid", uid);
        BindImage(cmd, "b", e.Before);
        BindImage(cmd, "a", e.After);
    }

    private static void BindImage(SqliteCommand cmd, string side, FlashcardScheduleImage image)
    {
        cmd.Parameters.AddWithValue($"${side}State", (int)image.State);
        cmd.Parameters.AddWithValue($"${side}Due", FlashcardSqlMap.Ts(image.DueDate));
        cmd.Parameters.AddWithValue($"${side}Stab", (object?)image.Stability ?? DBNull.Value);
        cmd.Parameters.AddWithValue($"${side}Diff", (object?)image.Difficulty ?? DBNull.Value);
        cmd.Parameters.AddWithValue($"${side}Reps", image.Reps);
        cmd.Parameters.AddWithValue($"${side}Lapses", image.Lapses);
        cmd.Parameters.AddWithValue($"${side}Step", image.LearningStepIndex);
        cmd.Parameters.AddWithValue($"${side}Last", (object?)FlashcardSqlMap.TsN(image.LastReviewedAt) ?? DBNull.Value);
        cmd.Parameters.AddWithValue($"${side}Buried", (object?)FlashcardSqlMap.TsN(image.BuriedUntil) ?? DBNull.Value);
    }
}
