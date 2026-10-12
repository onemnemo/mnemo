using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>
/// Stored instants are UTC and mean the same thing wherever they are read, which is what lets two
/// devices in different zones share one collection.
/// </summary>
public sealed partial class FlashcardUtcStorageTests
{
    private static readonly TimeZoneInfo Oslo = TimeZoneInfo.FindSystemTimeZoneById("Europe/Oslo");
    private static readonly TimeZoneInfo Tokyo = TimeZoneInfo.FindSystemTimeZoneById("Asia/Tokyo");

    // 23:30 in Oslo and 07:30 the next morning in Tokyo, so the two zones disagree about the date.
    private static readonly DateTimeOffset Answered = new(2026, 3, 5, 22, 30, 0, TimeSpan.Zero);

    [GeneratedRegex(@"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$")]
    private static partial Regex Timestamp();

    [Fact]
    public async Task A_card_graded_in_oslo_is_due_at_the_same_instant_and_counted_the_same_in_tokyo()
    {
        await using var h = new FlashcardStoreHarness(Answered, Oslo);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(
            FlashcardStoreHarness.Card("c1", deckId, "Q", "A"),
            FlashcardSchedule.NewFor("c1", Answered.AddDays(-30)) with
            {
                FsrsState = FlashcardFsrsState.Review,
                Stability = 20,
                Difficulty = 5,
                Reps = 4,
                LastReviewedAt = Answered.AddDays(-20),
            });

        var oslo = Study(h, h.Clock);
        var session = await oslo.StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Good);

        var due = (await h.Store.ReadAsync((conn, ct) => h.Schedules.GetAsync(conn, "c1", ct)))!.DueDate;
        var storedBefore = await RawAsync(h, "SELECT DueDate FROM FlashcardScheduling WHERE CardId = 'c1'");
        Assert.EndsWith("+00:00", storedBefore.Single());
        // The answering device snapped the due date to its own study day start.
        Assert.Equal(4, TimeZoneInfo.ConvertTime(due, Oslo).Hour);

        var tokyoTime = new TestTimeProvider(Answered, Tokyo);
        var tokyoClock = new FlashcardClock(tokyoTime);
        var tokyo = Study(h, tokyoClock);

        foreach (var probe in new[] { due.AddMinutes(-1), due.AddMinutes(1) })
        {
            h.Time.AdvanceTo(probe);
            tokyoTime.AdvanceTo(probe);
            var inOslo = await oslo.GetDueCountsAsync(deckId);
            var inTokyo = await tokyo.GetDueCountsAsync(deckId);
            Assert.Equal(inOslo, inTokyo);
            Assert.Equal(probe > due ? 1 : 0, inTokyo.Due);
        }

        Assert.Equal(storedBefore, await RawAsync(h, "SELECT DueDate FROM FlashcardScheduling WHERE CardId = 'c1'"));
    }

    [Fact]
    public async Task Every_instant_the_repositories_write_ends_in_a_zero_offset_whatever_offset_it_arrived_in()
    {
        var plusTwo = TimeSpan.FromHours(2);
        var minusEight = TimeSpan.FromHours(-8);
        var tokyoWall = TimeSpan.FromHours(9);
        var at = new DateTimeOffset(2026, 3, 5, 23, 30, 0, plusTwo);

        await using var h = new FlashcardStoreHarness(Answered, Oslo);
        await h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await h.Presets.UpsertAsync(conn, tx, FlashcardPreset.CreateStandard(at), ct);
            await h.Decks.UpsertAsync(conn, tx, new FlashcardDeckHeader(
                "deck-1", null, FlashcardPreset.StandardPresetId, "Deck", null, [], 0,
                at.ToOffset(tokyoWall), null, at.ToOffset(minusEight), at.ToOffset(tokyoWall)), ct);
            await h.Cards.InsertAsync(conn, tx, FlashcardStoreHarness.Card("c1", "deck-1", "Q", "A") with
            {
                CreatedAt = at.ToOffset(minusEight),
                UpdatedAt = at.ToOffset(tokyoWall),
            }, ct);
            await h.Schedules.UpsertAsync(conn, tx, new FlashcardSchedule(
                "c1", at.AddDays(3), 10, 5, 2, 0, FlashcardFsrsState.Review, 0,
                at.ToOffset(minusEight), at.AddHours(5).ToOffset(tokyoWall)), ct);
            await h.Reviews.AppendAsync(conn, tx, new FlashcardReviewLog(
                FlashcardReviewLog.Unassigned, "c1", "deck-1", "s", FlashcardReviewGrade.Good, at.ToOffset(tokyoWall),
                1, 3, 10, 5, FlashcardFsrsState.Review, FlashcardFsrsState.Review), ct);
            await h.Decks.SetLastStudiedAsync(conn, tx, "deck-1", at.ToOffset(minusEight), ct);
        });

        var tables = await RawAsync(h, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'Flashcard%' AND name NOT LIKE '%Fts%'");
        var seen = new List<string>();
        foreach (var table in tables)
        {
            var columns = await RawAsync(h, $"SELECT name FROM pragma_table_info('{table}')");
            foreach (var column in columns)
            {
                foreach (var value in await RawAsync(h, $"SELECT \"{column}\" FROM {table} WHERE typeof(\"{column}\") = 'text'"))
                {
                    if (Timestamp().IsMatch(value))
                        seen.Add($"{table}.{column} = {value}");
                }
            }
        }

        // Without a floor this would pass on a scan that found nothing to check.
        Assert.True(seen.Count >= 10, $"only {seen.Count} instants were found to check");
        Assert.DoesNotContain(seen, s => !s.EndsWith("+00:00", StringComparison.Ordinal));
    }

    private static FlashcardStudyService Study(FlashcardStoreHarness h, FlashcardClock clock) =>
        new(h.Store, h.Decks, h.Schedules, h.Presets, h.Reviews, h.DailyStats, h.Cards, h.Facts, new FsrsScheduler(clock), clock);

    private static Task<List<string>> RawAsync(FlashcardStoreHarness h, string sql) =>
        h.Store.ReadAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = sql;
            var values = new List<string>();
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                values.Add(Convert.ToString(reader.GetValue(0), CultureInfo.InvariantCulture) ?? string.Empty);
            return values;
        });
}
