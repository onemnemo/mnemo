using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Identity;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Tests.Widgets;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards.Persistence;

/// <summary>
/// Opening a collection that has reviews but no review ids, and one an older build has appended to
/// since the ids were added.
/// </summary>
public sealed class FlashcardReviewUidBackfillTests
{
    private static readonly DateTimeOffset Seeded = new(2026, 3, 4, 9, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset First = new(2026, 3, 5, 9, 30, 0, TimeSpan.Zero);

    [Fact]
    public async Task A_v13_collection_gets_an_id_for_every_review_in_order_and_each_schedule_names_its_newest()
    {
        var path = NewPath();
        try
        {
            // c1 has two answers inside one millisecond and a third that repeats the second exactly.
            await WriteV13Async(path,
            [
                ("c1", First, FlashcardReviewGrade.Good),
                ("c1", First.AddTicks(500), FlashcardReviewGrade.Hard),
                ("c1", First.AddTicks(500), FlashcardReviewGrade.Hard),
                ("c2", First.AddDays(1), FlashcardReviewGrade.Easy),
            ]);

            await using (var store = new FlashcardStore(new TestLogger(), path, new TestTimeProvider(Seeded)))
                await store.InitializeAsync();

            var rows = await ReadReviewsAsync(path);
            Assert.Equal(new long[] { 1, 2, 3, 4 }, rows.Select(r => r.Id).ToArray());
            Assert.All(rows, r => Assert.NotNull(r.Uid));
            Assert.Equal(4, rows.Select(r => r.Uid).Distinct(StringComparer.Ordinal).Count());

            Assert.Equal(ReviewUid.For("c1", First, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied), rows[0].Uid);
            Assert.Equal(ReviewUid.For("c1", First.AddTicks(500), FlashcardReviewGrade.Hard, FlashcardReviewOrigin.Studied), rows[1].Uid);
            // The repeat is a distinct review, so it steps a tick to find an id of its own.
            Assert.Equal(ReviewUid.For("c1", First.AddTicks(501), FlashcardReviewGrade.Hard, FlashcardReviewOrigin.Studied), rows[2].Uid);
            Assert.Equal(ReviewUid.For("c2", First.AddDays(1), FlashcardReviewGrade.Easy, FlashcardReviewOrigin.Studied), rows[3].Uid);

            var links = await ReadLinksAsync(path);
            Assert.Equal(rows[2].Uid, links["c1"]);
            Assert.Equal(rows[3].Uid, links["c2"]);
            Assert.Null(links["c3"]);
        }
        finally
        {
            FlashcardStoreUpgradeTests.Delete(path);
        }
    }

    [Fact]
    public async Task Running_the_step_again_changes_nothing()
    {
        var path = NewPath();
        try
        {
            await WriteV13Async(path,
            [
                ("c1", First, FlashcardReviewGrade.Good),
                ("c1", First, FlashcardReviewGrade.Good),
                ("c2", First.AddDays(1), FlashcardReviewGrade.Easy),
            ]);

            await using (var store = new FlashcardStore(new TestLogger(), path, new TestTimeProvider(Seeded)))
                await store.InitializeAsync();
            var before = await ReadReviewsAsync(path);
            var linksBefore = await ReadLinksAsync(path);

            // Stamping the old version back makes the upgrade step run over rows that already have ids.
            await ExecuteAsync(path, "DELETE FROM FlashcardSchemaVersion; INSERT INTO FlashcardSchemaVersion (Version, AppliedAt) VALUES (13, '2026-03-04T09:00:00.0000000+00:00');");
            await using (var store = new FlashcardStore(new TestLogger(), path, new TestTimeProvider(Seeded)))
                await store.InitializeAsync();

            Assert.Equal(before, await ReadReviewsAsync(path));
            Assert.Equal(linksBefore, await ReadLinksAsync(path));
        }
        finally
        {
            FlashcardStoreUpgradeTests.Delete(path);
        }
    }

    [Fact]
    public async Task Reviews_an_older_build_appended_are_given_ids_on_the_next_open_and_the_schedule_follows()
    {
        var path = NewPath();
        try
        {
            await WriteV13Async(path, [("c1", First, FlashcardReviewGrade.Good)]);
            await using (var store = new FlashcardStore(new TestLogger(), path, new TestTimeProvider(Seeded)))
                await store.InitializeAsync();
            var original = (await ReadReviewsAsync(path)).Single().Uid;

            // What a build without the columns does: a review with no id, and a schedule moved on
            // by a plain update that does not know the link exists.
            var later = First.AddDays(3);
            await ExecuteAsync(path, $"""
                INSERT INTO FlashcardReviews (CardId, DeckId, SessionId, Grade, ReviewedAt, ElapsedDays, ScheduledDays, StateAfter, Origin)
                VALUES ('c1', 'deck-1', 's', 3, '{FlashcardSqlMapText(later)}', 3, 4, 2, 0);
                UPDATE FlashcardScheduling SET LastReviewedAt = '{FlashcardSqlMapText(later)}' WHERE CardId = 'c1';
                """);

            await using (var store = new FlashcardStore(new TestLogger(), path, new TestTimeProvider(Seeded)))
                await store.InitializeAsync();

            var rows = await ReadReviewsAsync(path);
            Assert.Equal(original, rows[0].Uid);
            Assert.Equal(ReviewUid.For("c1", later, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied), rows[1].Uid);
            Assert.Equal(rows[1].Uid, (await ReadLinksAsync(path))["c1"]);
        }
        finally
        {
            FlashcardStoreUpgradeTests.Delete(path);
        }
    }

    [Fact]
    public async Task Identical_answers_get_their_ids_by_content_and_not_by_local_row_order()
    {
        var path = NewPath();
        try
        {
            await WriteV13Async(path,
            [
                ("c1", First, FlashcardReviewGrade.Good),
                ("c1", First, FlashcardReviewGrade.Good),
            ]);
            // The lower local id holds the session that sorts later.
            await ExecuteAsync(path, "UPDATE FlashcardReviews SET SessionId = 'b' WHERE Id = 1; UPDATE FlashcardReviews SET SessionId = 'a' WHERE Id = 2;");

            await using (var store = new FlashcardStore(new TestLogger(), path, new TestTimeProvider(Seeded)))
                await store.InitializeAsync();

            var rows = await ReadAsync(path, "SELECT SessionId, Uid FROM FlashcardReviews");
            var bySession = rows.ToDictionary(r => (string)r[0]!, r => (string?)r[1], StringComparer.Ordinal);
            Assert.Equal(ReviewUid.For("c1", First, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied), bySession["a"]);
            Assert.Equal(ReviewUid.For("c1", First.AddTicks(1), FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied), bySession["b"]);
        }
        finally
        {
            FlashcardStoreUpgradeTests.Delete(path);
        }
    }

    private static string NewPath() => Path.Combine(Path.GetTempPath(), $"mnemo_reviewuid_{Guid.NewGuid():N}.db");

    private static string FlashcardSqlMapText(DateTimeOffset value) =>
        value.ToUniversalTime().ToString("O", System.Globalization.CultureInfo.InvariantCulture);

    /// <summary>
    /// Builds a collection with the given answers through the current build, then strips what the
    /// version added, so the file is a real v13 one holding real rows. Card c3 has a last reviewed
    /// time and no review, the way an imported schedule does.
    /// </summary>
    private static async Task WriteV13Async(string path, IReadOnlyList<(string CardId, DateTimeOffset At, FlashcardReviewGrade Grade)> answers)
    {
        await using (var store = new FlashcardStore(new TestLogger(), path, new TestTimeProvider(Seeded)))
        {
            await store.InitializeAsync();
            await store.WriteAsync(async (conn, tx, ct) =>
            {
                await new PresetRepository().UpsertAsync(conn, tx, FlashcardPreset.CreateStandard(Seeded), ct);
                await new DeckRepository().UpsertAsync(conn, tx, new FlashcardDeckHeader(
                    "deck-1", null, FlashcardPreset.StandardPresetId, "Deck", null, [], 0, null, null, Seeded, Seeded), ct);
                var cards = new CardRepository();
                var schedules = new ScheduleRepository();
                var reviews = new ReviewRepository();
                foreach (var cardId in new[] { "c1", "c2", "c3" })
                {
                    await cards.InsertAsync(conn, tx, FlashcardStoreHarness.Card(cardId, "deck-1", "Q", "A"), ct);
                    var newest = answers.Where(a => a.CardId == cardId).Select(a => (DateTimeOffset?)a.At).DefaultIfEmpty(null).Max();
                    await schedules.UpsertAsync(conn, tx, FlashcardSchedule.NewFor(cardId, Seeded) with
                    {
                        FsrsState = FlashcardFsrsState.Review,
                        LastReviewedAt = cardId == "c3" ? First : newest,
                    }, ct);
                }

                foreach (var (cardId, at, grade) in answers)
                {
                    await reviews.AppendAsync(conn, tx, new FlashcardReviewLog(
                        FlashcardReviewLog.Unassigned, cardId, "deck-1", "s", grade, at, 0, 1, null, null,
                        FlashcardFsrsState.New, FlashcardFsrsState.Review), ct);
                }
            });
        }

        await FlashcardStoreVersionMatrixTests.StripReviewUidAsync(path);
        await FlashcardStoreUpgradeTests.SetVersionAsync(path, 13);
    }

    private static async Task<List<(long Id, string? Uid)>> ReadReviewsAsync(string path)
    {
        var rows = await ReadAsync(path, "SELECT Id, Uid FROM FlashcardReviews ORDER BY Id");
        return rows.Select(r => ((long)r[0]!, (string?)r[1])).ToList();
    }

    private static async Task<Dictionary<string, string?>> ReadLinksAsync(string path)
    {
        var rows = await ReadAsync(path, "SELECT CardId, LastReviewUid FROM FlashcardScheduling");
        return rows.ToDictionary(r => (string)r[0]!, r => (string?)r[1], StringComparer.Ordinal);
    }

    private static async Task<List<object?[]>> ReadAsync(string path, string sql)
    {
        SqliteTestPools.ClearPoolFor(path);
        await using var conn = new SqliteConnection($"Data Source={path};Pooling=False");
        await conn.OpenAsync();
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        var rows = new List<object?[]>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            var row = new object?[reader.FieldCount];
            for (var i = 0; i < row.Length; i++)
                row[i] = reader.IsDBNull(i) ? null : reader.GetValue(i);
            rows.Add(row);
        }

        return rows;
    }

    private static Task ExecuteAsync(string path, string sql) => FlashcardStoreVersionMatrixTests.ExecuteAsync(path, sql);
}
