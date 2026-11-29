using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Services.ImportExport.Adapters;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

[Collection(AnkiPackageFixture.TestCollection)]
public sealed class FlashcardAnkiReviewHistoryTests
{
    private static readonly DateTimeOffset Now = new(2026, 3, 5, 9, 30, 0, TimeSpan.Zero);

    private const int Learn = 0;

    private const int Review = 1;

    private const int Filtered = 3;

    private const int Manual = 4;

    private const string ClozeText = "{{c1::Lidocaine}} is class {{c2::Ib}} and blocks {{c3::sodium}} channels";

    private static readonly AnkiFixtureNoteType ClozeNoteType = new(
        Id: 1700000000001L,
        Name: "Cloze",
        FieldNames: ["Text", "Extra"],
        Templates: [new AnkiFixtureTemplate("Cloze", "{{cloze:Text}}", "{{cloze:Text}}<br>{{Extra}}")],
        IsCloze: true);

    private static IReadOnlyList<AnkiFixtureReview> ThreeAnswers() =>
    [
        new(Now.AddDays(-20), Ease: 3, Interval: 1, LastInterval: 0, Type: Learn),
        new(Now.AddDays(-10), Ease: 3, Interval: 10, LastInterval: 1, Type: Review),
        new(Now.AddDays(-3), Ease: 1, Interval: -600, LastInterval: 10, Type: Review),
    ];

    [Fact]
    public async Task Import_ReviewLog_LandsAsAnsweredRowsMarkedAsHavingComeFromElsewhere()
    {
        var apkg = await AnkiPackageFixture.WriteAsync(
            AnkiFixtureLayout.Legacy,
            [new AnkiFixtureCard("Pharmacology", "Lidocaine", "Class Ib", Reviews: ThreeAnswers())],
            new Dictionary<string, byte[]>());

        try
        {
            await using var world = await ImportAsync(apkg);

            var card = Assert.Single(world.Cards);
            var reviews = await world.HistoryForAsync(card.Id);
            Assert.Equal(3, reviews.Count);

            Assert.Equal(
                new[] { FlashcardReviewGrade.Good, FlashcardReviewGrade.Good, FlashcardReviewGrade.Again },
                reviews.Select(r => r.Grade).ToArray());
            Assert.Equal(
                ThreeAnswers().Select(a => a.At).ToArray(),
                reviews.Select(r => r.ReviewedAt).ToArray());

            Assert.All(reviews, r => Assert.Equal(FlashcardReviewOrigin.Imported, r.Origin));

            var sessionId = Assert.Single(reviews.Select(r => r.SessionId).Distinct(StringComparer.Ordinal));
            Assert.True(FlashcardImportedReviews.IsImportedSession(sessionId));

            Assert.Equal(
                new FlashcardFsrsState?[] { FlashcardFsrsState.New, FlashcardFsrsState.Review, FlashcardFsrsState.Review },
                reviews.Select(r => r.StateBefore).ToArray());
            Assert.Equal(
                new[] { FlashcardFsrsState.Review, FlashcardFsrsState.Review, FlashcardFsrsState.Relearning },
                reviews.Select(r => r.StateAfter).ToArray());

            Assert.Equal(new[] { 0d, 1d, 10d }, reviews.Select(r => r.ElapsedDays).ToArray());
            Assert.Equal(new[] { 1d, 10d, 600d / 86400d }, reviews.Select(r => r.ScheduledDays).ToArray());

            var warning = Assert.Single(world.Warnings, w => w.Key == "AnkiReviewHistoryImportedMany");
            Assert.Equal("3", warning.Params["count"]);
            Assert.Equal("AnkiReviewHistoryImportedOne", warning.OneKey);
            Assert.Equal(TransferWarningSeverity.Info, warning.Severity);
        }
        finally
        {
            File.Delete(apkg);
        }
    }

    [Fact]
    public async Task Import_ClozeNoteHistory_StaysOnTheDeletionThatWasActuallyAnswered()
    {
        var apkg = await AnkiPackageFixture.WriteAsync(
            AnkiFixtureLayout.Legacy,
            [
                new AnkiFixtureCard("Pharmacology", ClozeText, "Shortens repolarisation.", NoteType: ClozeNoteType, CardRows:
                [
                    new AnkiFixtureCardRow(0, Reviews: [new AnkiFixtureReview(Now.AddDays(-9), 3, 5, 0, Learn)]),
                    new AnkiFixtureCardRow(1, Reviews:
                    [
                        new AnkiFixtureReview(Now.AddDays(-8), 3, 2, 0, Learn),
                        new AnkiFixtureReview(Now.AddDays(-6), 2, 4, 2, Review),
                    ]),
                    new AnkiFixtureCardRow(2),
                ]),
            ],
            new Dictionary<string, byte[]>());

        try
        {
            await using var world = await ImportAsync(apkg);
            var byKey = world.Cards.ToDictionary(c => c.LayoutKey!, StringComparer.Ordinal);
            Assert.Equal(3, byKey.Count);

            Assert.Single(await world.HistoryForAsync(byKey["c1"].Id));
            Assert.Equal(2, (await world.HistoryForAsync(byKey["c2"].Id)).Count);

            Assert.Empty(await world.HistoryForAsync(byKey["c3"].Id));

            var second = await world.HistoryForAsync(byKey["c2"].Id);
            Assert.Equal(
                new[] { FlashcardReviewGrade.Good, FlashcardReviewGrade.Hard },
                second.Select(r => r.Grade).ToArray());
        }
        finally
        {
            File.Delete(apkg);
        }
    }

    [Fact]
    public async Task Import_ReviewLog_CountsTowardsRetentionAndReachesTheOptimizer()
    {
        var apkg = await AnkiPackageFixture.WriteAsync(
            AnkiFixtureLayout.Legacy,
            [new AnkiFixtureCard("Pharmacology", "Lidocaine", "Class Ib", Reviews: ThreeAnswers())],
            new Dictionary<string, byte[]>());

        try
        {
            await using var world = await ImportAsync(apkg);

            var stats = new FlashcardStatsService(
                world.Harness.Store, world.Harness.Reviews, world.Harness.TestAttempts,
                world.Harness.Decks, world.Harness.Presets, world.Harness.Clock);

            Assert.Equal(67, await stats.GetTrueRetentionAsync(world.DeckId));

            var optimizer = new FlashcardOptimizerService(
                world.Harness.Store, world.Harness.Presets, world.Harness.Reviews);
            var optimization = await optimizer.OptimizePresetAsync(FlashcardPreset.StandardPresetId);

            Assert.NotNull(optimization);
            Assert.Equal(3, optimization!.ReviewsAvailable);

            Assert.Equal(2, optimization.ReviewsScored);
        }
        finally
        {
            File.Delete(apkg);
        }
    }

    [Fact]
    public async Task Import_RowsThatAreNotAnswers_AreNotReadAsGradesNobodyGave()
    {
        var apkg = await AnkiPackageFixture.WriteAsync(
            AnkiFixtureLayout.Legacy,
            [
                new AnkiFixtureCard("Pharmacology", "Lidocaine", "Class Ib", Reviews:
                [
                    new AnkiFixtureReview(Now.AddDays(-20), Ease: 3, Interval: 1, Type: Learn),
                    new AnkiFixtureReview(Now.AddDays(-15), Ease: 0, Interval: 30, Type: Manual),
                    new AnkiFixtureReview(Now.AddDays(-12), Ease: 4, Interval: 20, Type: Filtered),
                ]),
            ],
            new Dictionary<string, byte[]>());

        try
        {
            await using var world = await ImportAsync(apkg);

            var card = Assert.Single(world.Cards);
            var review = Assert.Single(await world.HistoryForAsync(card.Id));
            Assert.Equal(Now.AddDays(-20), review.ReviewedAt);
        }
        finally
        {
            File.Delete(apkg);
        }
    }

    [Fact]
    public async Task ExportThenImport_HistorySurvivesTheRoundTrip()
    {
        var apkg = await AnkiPackageFixture.WriteAsync(
            AnkiFixtureLayout.Legacy,
            [
                new AnkiFixtureCard("Pharmacology", "Lidocaine", "Class Ib", Reviews: ThreeAnswers()),
                new AnkiFixtureCard("Pharmacology", "Amiodarone", "Class III", Reviews:
                [
                    new AnkiFixtureReview(Now.AddDays(-4), Ease: 4, Interval: 25, LastInterval: 6, Type: Review),
                ]),
            ],
            new Dictionary<string, byte[]>());

        var written = Path.Combine(Path.GetTempPath(), $"mnemo_anki_history_{Guid.NewGuid():N}.apkg");

        try
        {
            await using (var world = await ImportAsync(apkg))
            {
                var export = await world.Adapter.ExportAsync(new ImportExportRequest { FilePath = written });
                Assert.True(export.Success, export.ErrorMessage);
            }

            var contents = await AnkiPackageInspector.ReadAsync(written);
            Assert.Equal(4, contents.Reviews.Count);
            Assert.Equal(
                ThreeAnswers().Select(a => a.At.ToUnixTimeMilliseconds()).OrderBy(id => id).ToArray(),
                contents.Reviews.Where(r => r.Ease != 4).Select(r => r.Id).OrderBy(id => id).ToArray());

            var learned = Assert.Single(contents.Reviews, r => r.Id == Now.AddDays(-20).ToUnixTimeMilliseconds());
            Assert.Equal(Learn, learned.Type);
            Assert.Equal(1, learned.Interval);

            await using var again = await ImportAsync(written);
            var byFront = again.Cards.ToDictionary(c => c.Front, StringComparer.Ordinal);

            var lidocaine = await again.HistoryForAsync(byFront["Lidocaine"].Id);
            Assert.Equal(
                new[] { FlashcardReviewGrade.Good, FlashcardReviewGrade.Good, FlashcardReviewGrade.Again },
                lidocaine.Select(r => r.Grade).ToArray());
            Assert.Equal(ThreeAnswers().Select(a => a.At).ToArray(), lidocaine.Select(r => r.ReviewedAt).ToArray());
            Assert.Equal(new[] { 1d, 10d, 600d / 86400d }, lidocaine.Select(r => r.ScheduledDays).ToArray());

            var amiodarone = Assert.Single(await again.HistoryForAsync(byFront["Amiodarone"].Id));
            Assert.Equal(FlashcardReviewGrade.Easy, amiodarone.Grade);
            Assert.Equal(Now.AddDays(-4), amiodarone.ReviewedAt);
            Assert.Equal(6d, amiodarone.ElapsedDays);
        }
        finally
        {
            File.Delete(apkg);
            File.Delete(written);
        }
    }

    [Fact]
    public async Task Export_CardTheTrashIsHolding_DoesNotShipItsHistory()
    {
        var apkg = await AnkiPackageFixture.WriteAsync(
            AnkiFixtureLayout.Legacy,
            [
                new AnkiFixtureCard("Pharmacology", "Lidocaine", "Class Ib", Reviews: ThreeAnswers()),
                new AnkiFixtureCard("Pharmacology", "Amiodarone", "Class III", Reviews:
                [
                    new AnkiFixtureReview(Now.AddDays(-4), Ease: 4, Interval: 25, LastInterval: 6, Type: Review),
                ]),
            ],
            new Dictionary<string, byte[]>());

        var written = Path.Combine(Path.GetTempPath(), $"mnemo_anki_held_{Guid.NewGuid():N}.apkg");

        try
        {
            await using (var world = await ImportAsync(apkg))
            {
                var held = Assert.Single(world.Cards, c => c.Front == "Amiodarone");
                await world.HoldAsync(held.Id);

                var export = await world.Adapter.ExportAsync(new ImportExportRequest { FilePath = written });
                Assert.True(export.Success, export.ErrorMessage);
            }

            var contents = await AnkiPackageInspector.ReadAsync(written);

            Assert.Single(contents.Cards);
            Assert.Equal(3, contents.Reviews.Count);
            Assert.DoesNotContain(contents.Reviews, r => r.Id == Now.AddDays(-4).ToUnixTimeMilliseconds());
        }
        finally
        {
            File.Delete(apkg);
            File.Delete(written);
        }
    }

    private sealed class ImportedWorld : IAsyncDisposable
    {
        public required FlashcardStoreHarness Harness { get; init; }
        public required string DeckId { get; init; }
        public required IReadOnlyList<Flashcard> Cards { get; init; }
        public required IReadOnlyList<TransferWarning> Warnings { get; init; }
        public required FlashcardsAnkiFormatAdapter Adapter { get; init; }

        public Task<IReadOnlyList<FlashcardReviewLog>> HistoryForAsync(string cardId) =>
            Harness.Store.ReadAsync((conn, ct) => Harness.Reviews.ListForCardsAsync(conn, [cardId], ct));

        public Task HoldAsync(string cardId) =>
            Harness.Store.WriteAsync(async (conn, tx, ct) =>
            {
                await using var cmd = conn.CreateCommand();
                cmd.Transaction = tx;
                cmd.CommandText = "UPDATE FlashcardCards SET TrashId = $trash WHERE Id = $id;";
                cmd.Parameters.AddWithValue("$trash", "trash-entry");
                cmd.Parameters.AddWithValue("$id", cardId);
                await cmd.ExecuteNonQueryAsync(ct);
            });

        public ValueTask DisposeAsync() => Harness.DisposeAsync();
    }

    private static async Task<ImportedWorld> ImportAsync(string apkg)
    {
        var h = new FlashcardStoreHarness(Now);
        try
        {
            await h.Store.InitializeAsync();
            var library = NewLibrary(h);
            var cardService = NewCards(h);
            var adapter = NewAdapter(h, library, cardService);

            var result = await adapter.ImportAsync(new ImportExportRequest { FilePath = apkg });
            Assert.True(result.Success, result.ErrorMessage);

            var deck = Assert.Single(await library.ListDecksAsync());
            var page = await cardService.ListCardsAsync(new FlashcardCardQuery(deck.Id, Limit: 200));

            return new ImportedWorld
            {
                Harness = h,
                DeckId = deck.Id,
                Cards = [.. page.Items.Select(v => v.Card)],
                Warnings = result.Warnings,
                Adapter = adapter,
            };
        }
        catch
        {
            await h.DisposeAsync();
            throw;
        }
    }

    private static FlashcardCardService NewCards(FlashcardStoreHarness h) =>
        new(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);

    private static FlashcardsAnkiFormatAdapter NewAdapter(
        FlashcardStoreHarness h,
        FlashcardLibraryService library,
        FlashcardCardService cardSvc) =>
        new(library, cardSvc, h.FactService,
            new FlashcardPresetService(h.Store, h.Presets, h.Decks, h.Clock),
            h.Clock, new FlashcardReviewHistoryService(h.Store, h.Reviews), TestImages.Store(AnkiPackageFixture.NewImagesDirectory()));

    private static FlashcardLibraryService NewLibrary(FlashcardStoreHarness h) =>
        new(h.Store, h.Folders, h.Decks, h.Cards, h.Facts, h.Schedules, h.Reviews, h.DailyStats, h.Presets, h.Clock);
}
