using System.Diagnostics;
using System.Globalization;
using System.Text.Json.Nodes;
using Mnemo.Core.Models;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Adapters;
using Mnemo.Infrastructure.Services.Sync.Crypto;
using Mnemo.Infrastructure.Services.Sync.Engine;
using Mnemo.Infrastructure.Services.Sync.State;
using Mnemo.Infrastructure.Tests.Notes;
using Xunit;
using Xunit.Abstractions;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>Runs only when SYNC_BENCH=1. Run scripts/sync-bench.ps1 to produce the numbers.</summary>
public sealed class BenchFactAttribute : FactAttribute
{
    public BenchFactAttribute()
    {
        if (Environment.GetEnvironmentVariable("SYNC_BENCH") != "1")
            Skip = "Set SYNC_BENCH=1 to run the scan cost measurement.";
    }
}

public sealed class SyncScanBenchTests
{
    private readonly ITestOutputHelper _output;

    public SyncScanBenchTests(ITestOutputHelper output)
    {
        _output = output;
    }

    private static int Setting(string name, int fallback) =>
        int.TryParse(Environment.GetEnvironmentVariable(name), CultureInfo.InvariantCulture, out var value) && value > 0 ? value : fallback;

    private void Report(string line)
    {
        _output.WriteLine(line);
        if (Environment.GetEnvironmentVariable("SYNC_BENCH_OUT") is { Length: > 0 } path)
            File.AppendAllText(path, line + Environment.NewLine);
    }

    /// <summary>Times one run and reports it only after <paramref name="prove"/> has checked its output.</summary>
    private async Task<T> TimedAsync<T>(string label, Func<Task<T>> run, Action<T> prove, Func<T, string>? describe = null)
    {
        var watch = Stopwatch.StartNew();
        var result = await run();
        watch.Stop();
        prove(result);
        Report($"{label}: {watch.Elapsed.TotalMilliseconds:F0} ms, single sample{(describe is null ? "" : " (" + describe(result) + ")")}");
        return result;
    }

    [BenchFact]
    public async Task Notes_scan_cost()
    {
        var count = Setting("SYNC_BENCH_NOTES", 10_000);
        await using var h = new NoteSidMigrationHarness();
        var ids = new List<string>(count);
        var seeding = Stopwatch.StartNew();
        for (var i = 0; i < count; i++)
        {
            var id = "note-" + i.ToString("D6", CultureInfo.InvariantCulture);
            ids.Add(id);
            await h.Storage.SaveAsync($"note_{id}", Note(id, i));
        }
        await h.Storage.SaveAsync("notes_index", ids);
        Report($"notes seeded: {count} in {seeding.Elapsed.TotalSeconds:F1} s");

        var adapter = new NoteSyncAdapter(h.Notes, h.Folders, null!, h.Storage, h.Store);
        // Proof the work is real: every seeded note came back, with a body, identical on the second read.
        var cold = await TimedAsync("notes adapter scan, cold", () => adapter.ScanAsync(default), r =>
        {
            Assert.Equal(count, r.Count);
            Assert.Equal(ids.Order(StringComparer.Ordinal), r.Select(e => e.Id));
            Assert.All(r, e => Assert.Contains("\"blocks\"", e.Body, StringComparison.Ordinal));
        }, r => r.Count + " entities");
        await TimedAsync("notes adapter scan, warm", () => adapter.ScanAsync(default), r => Assert.Equal(cold.Select(e => e.Body), r.Select(e => e.Body)), r => r.Count + " entities");

        var folders = new NoteFolderSyncAdapter(h.Folders, null!);
        await TimedAsync("note folders adapter scan (hinted kind, no folders)", () => folders.ScanAsync(default), r => Assert.Empty(r), r => r.Count + " entities");

        var remote = new FakeSyncStore();
        var transport = new FakeSyncTransport(remote);
        var dir = Path.Combine(Path.GetTempPath(), "mnemo_sync_bench_" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try
        {
            var state = new SqliteSyncStateStore(Path.Combine(dir, "sync.db"));
            var library = await LibraryTestKit.OpenOrCreateAsync(transport, "bench", 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
            var engine = new SyncEngine(transport, library, new ISyncEntityAdapter[] { adapter, folders }, state, TimeProvider.System, "bench");

            await TimedAsync("engine first run, full scan", () => engine.SyncOnceAsync(default), r => Assert.Equal(count, r.Emitted), r => $"emitted {r.Emitted}");
            await TimedAsync("engine run with nothing changed, full scan", () => engine.SyncOnceAsync(default), r => Assert.Equal(0, r.Emitted), r => $"emitted {r.Emitted}");
            await TimedAsync("engine run with nothing changed, hinted to note-folder", () => engine.SyncOnceAsync(default, false, SyncScan.Hinted(new[] { "note-folder" })), r => Assert.Equal(0, r.Emitted), r => $"emitted {r.Emitted}");
            await TimedAsync("engine run with nothing changed, no scan", () => engine.SyncOnceAsync(default, false, SyncScan.None), r => Assert.Equal(0, r.Emitted), r => $"emitted {r.Emitted}");

            var edited = await h.Notes.GetNoteAsync("note-000007");
            edited!.Title = "edited";
            await h.Notes.SaveNoteAsync(edited);
            await TimedAsync("engine run after one edit, hinted to note", () => engine.SyncOnceAsync(default, false, SyncScan.Hinted(new[] { "note" })), r => Assert.Equal(1, r.Emitted), r => $"emitted {r.Emitted}");
        }
        finally
        {
            Directory.Delete(dir, true);
        }
    }

    [BenchFact]
    public async Task Flashcards_scan_cost()
    {
        var cards = Setting("SYNC_BENCH_CARDS", 10_000);
        var perCard = Setting("SYNC_BENCH_REVIEWS_PER_CARD", 20);
        await using var h = new FlashcardSyncHarness();
        await h.Fc.SeedDeckAsync("deck-1");
        var seeding = Stopwatch.StartNew();
        await SeedLibraryAsync(h, cards, perCard);
        Report($"flashcards seeded: {cards} cards, {cards * perCard} reviews in {seeding.Elapsed.TotalSeconds:F1} s");

        var expected = new Dictionary<string, long>
        {
            ["flashcard-preset"] = await h.CountAsync("SELECT COUNT(*) FROM FlashcardPresets;"),
            ["flashcard-card-type"] = await h.CountAsync("SELECT COUNT(*) FROM FlashcardCardTypes;"),
            ["flashcard-folder"] = 0,
            ["flashcard-deck"] = 1,
            ["flashcard-fact"] = 0,
            ["flashcard-card"] = cards,
            ["flashcard-schedule"] = cards,
            ["flashcard-review-day"] = cards * perCard,
        };
        Assert.Equal(1, expected["flashcard-preset"]);
        Assert.True(expected["flashcard-card-type"] > 0);
        foreach (var adapter in h.Adapters.Values.OrderBy(a => a.Tier))
            await TimedAsync($"{adapter.Kind} scan", () => adapter.ScanAsync(default), r => Assert.Equal(expected[adapter.Kind], r.Count), r => r.Count + " entities");

        // The review day bodies must hold every review exactly once.
        var days = await h["flashcard-review-day"].ScanAsync(default);
        var reviews = days.Sum(d => ((JsonArray)JsonNode.Parse(d.Body)!["reviews"]!).Count);
        Assert.Equal(cards * perCard, reviews);
        Report($"review day entities: {days.Count} holding {reviews} reviews, body bytes {days.Sum(d => d.Body.Length)}");
    }

    private static Note Note(string id, int i)
    {
        var blocks = new List<Block>();
        for (var b = 0; b < 8; b++)
        {
            blocks.Add(new Block
            {
                Id = $"{id}-b{b}",
                Type = BlockType.Text,
                Spans = { InlineSpan.Plain($"Paragraph {b} of note {i}. " + new string('x', 160)) },
            });
        }
        return new Note { NoteId = id, Title = "Note " + i, CreatedAt = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc), Blocks = blocks };
    }

    private static async Task SeedLibraryAsync(FlashcardSyncHarness h, int cards, int perCard)
    {
        var start = new DateTimeOffset(2025, 1, 1, 0, 0, 0, TimeSpan.Zero);
        await h.Fc.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await using var card = conn.CreateCommand();
            card.Transaction = tx;
            card.CommandText = """
                INSERT INTO FlashcardCards (Id, DeckId, Type, Front, Back, TagsJson, State, IsFlagged, AttachmentsJson, CreatedAt, UpdatedAt)
                VALUES ($id, 'deck-1', 0, $front, $back, '[]', 0, 0, '[]', $now, $now);
                """;
            var cId = card.Parameters.Add("$id", Microsoft.Data.Sqlite.SqliteType.Text);
            var cFront = card.Parameters.Add("$front", Microsoft.Data.Sqlite.SqliteType.Text);
            var cBack = card.Parameters.Add("$back", Microsoft.Data.Sqlite.SqliteType.Text);
            card.Parameters.AddWithValue("$now", FlashcardSyncHarness.Ts(start));

            await using var schedule = conn.CreateCommand();
            schedule.Transaction = tx;
            schedule.CommandText = """
                INSERT INTO FlashcardScheduling (CardId, DueDate, Stability, Difficulty, Reps, Lapses, FsrsState, LearningStepIndex, LastReviewedAt, LastReviewUid)
                VALUES ($id, $due, 12.5, 5.5, $reps, 0, 2, 0, $last, $uid);
                """;
            var sId = schedule.Parameters.Add("$id", Microsoft.Data.Sqlite.SqliteType.Text);
            var sDue = schedule.Parameters.Add("$due", Microsoft.Data.Sqlite.SqliteType.Text);
            var sReps = schedule.Parameters.Add("$reps", Microsoft.Data.Sqlite.SqliteType.Integer);
            var sLast = schedule.Parameters.Add("$last", Microsoft.Data.Sqlite.SqliteType.Text);
            var sUid = schedule.Parameters.Add("$uid", Microsoft.Data.Sqlite.SqliteType.Text);

            await using var review = conn.CreateCommand();
            review.Transaction = tx;
            review.CommandText = """
                INSERT INTO FlashcardReviews (CardId, DeckId, SessionId, Grade, ReviewedAt, ElapsedDays, ScheduledDays, StabilityAfter, DifficultyAfter, StateBefore, StateAfter, Origin, Uid)
                VALUES ($card, 'deck-1', 's1', 3, $at, 7, 7, 12.5, 5.5, 2, 2, 0, $uid);
                """;
            var rCard = review.Parameters.Add("$card", Microsoft.Data.Sqlite.SqliteType.Text);
            var rAt = review.Parameters.Add("$at", Microsoft.Data.Sqlite.SqliteType.Text);
            var rUid = review.Parameters.Add("$uid", Microsoft.Data.Sqlite.SqliteType.Text);

            for (var c = 0; c < cards; c++)
            {
                var id = "card-" + c.ToString("D6", CultureInfo.InvariantCulture);
                cId.Value = id;
                cFront.Value = "Question " + c;
                cBack.Value = "Answer " + c;
                await card.ExecuteNonQueryAsync(ct);

                var last = start.AddDays((perCard - 1) * 7 + c % 7);
                sId.Value = id;
                sDue.Value = FlashcardSyncHarness.Ts(last.AddDays(7));
                sReps.Value = perCard;
                sLast.Value = FlashcardSyncHarness.Ts(last);
                sUid.Value = $"uid-{c}-{perCard - 1}";
                await schedule.ExecuteNonQueryAsync(ct);

                for (var r = 0; r < perCard; r++)
                {
                    rCard.Value = id;
                    rAt.Value = FlashcardSyncHarness.Ts(start.AddDays(r * 7 + c % 7));
                    rUid.Value = $"uid-{c}-{r}";
                    await review.ExecuteNonQueryAsync(ct);
                }
            }
        });
    }

    [BenchFact]
    public async Task Notes_partial_scan_cost()
    {
        var count = Setting("SYNC_BENCH_NOTES", 10_000);
        await using var h = new NoteSidMigrationHarness();
        var ids = new List<string>(count);
        for (var i = 0; i < count; i++)
        {
            var id = "note-" + i.ToString("D6", CultureInfo.InvariantCulture);
            ids.Add(id);
            await h.Storage.SaveAsync($"note_{id}", Note(id, i));
        }
        await h.Storage.SaveAsync("notes_index", ids);
        var adapter = new NoteSyncAdapter(h.Notes, h.Folders, null!, h.Storage, h.Store);
        var full = await TimedAsync("notes full scan (for comparison)", () => adapter.ScanAsync(default), r => Assert.Equal(count, r.Count), r => r.Count + " entities");
        var bodies = full.ToDictionary(e => e.Id, e => e.Body, StringComparer.Ordinal);

        foreach (var size in new[] { 1, 100 })
        {
            var stride = Math.Max(1, count / size);
            var wanted = Enumerable.Range(0, Math.Min(size, count)).Select(i => ids[(i * stride + 7) % count]).ToHashSet(StringComparer.Ordinal);
            // Proof: every asked id came back with the full scan's exact body.
            await TimedAsync($"notes partial scan of {wanted.Count}", () => adapter.ScanAsync(wanted, default), r =>
            {
                Assert.Equal(wanted.Count, r.Count);
                Assert.All(r, e => Assert.Equal(bodies[e.Id], e.Body));
            }, r => r.Count + " entities");
        }
    }

    [BenchFact]
    public async Task Review_day_partial_scan_cost()
    {
        var cards = Setting("SYNC_BENCH_CARDS", 10_000);
        var perCard = Setting("SYNC_BENCH_REVIEWS_PER_CARD", 20);
        await using var h = new FlashcardSyncHarness();
        await h.Fc.SeedDeckAsync("deck-1");
        await SeedLibraryAsync(h, cards, perCard);
        var adapter = (ISyncPartialScanAdapter)h["flashcard-review-day"];
        var full = await TimedAsync("review day full scan (for comparison)", () => adapter.ScanAsync(default), r => Assert.Equal(cards * perCard, r.Count), r => r.Count + " entities");

        var day = full.First(e => e.Id.StartsWith("card-000007/", StringComparison.Ordinal));
        // Proof: the one day came back with the full scan's exact body.
        await TimedAsync("review day partial scan of 1 card day", () => adapter.ScanAsync(new HashSet<string>(StringComparer.Ordinal) { day.Id }, default), r =>
        {
            Assert.Equal(day.Body, Assert.Single(r).Body);
            Assert.Equal(day.Id, r[0].Id);
        }, r => r.Count + " entities");

        var cardAdapter = (ISyncPartialScanAdapter)h["flashcard-card"];
        var cardBodies = (await cardAdapter.ScanAsync(default)).ToDictionary(e => e.Id, e => e.Body, StringComparer.Ordinal);
        var stride = Math.Max(1, cards / 100);
        var hundred = Enumerable.Range(0, Math.Min(100, cards))
            .Select(i => "card-" + (i * stride % cards).ToString("D6", CultureInfo.InvariantCulture))
            .ToHashSet(StringComparer.Ordinal);
        await TimedAsync($"flashcard-card partial scan of {hundred.Count}", () => cardAdapter.ScanAsync(hundred, default), r =>
        {
            Assert.Equal(hundred.Count, r.Count);
            Assert.All(r, e => Assert.Equal(cardBodies[e.Id], e.Body));
        }, r => r.Count + " entities");
    }
}
