using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Enums;
using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

public sealed class FlashcardBackupPackageTests
{
    private static readonly DateTimeOffset Now = new(2026, 3, 4, 9, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task A_backup_puts_a_whole_collection_back_with_its_own_ids()
    {
        await using var source = await SeededCollectionAsync();
        var original = await ReadCollectionAsync(source);

        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        var result = await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(package));

        Assert.Equal(1, result.ImportedCount);
        var restored = await ReadCollectionAsync(target);
        Assert.Equal(original, restored);
    }

    [Fact]
    public async Task A_picture_from_the_shared_directory_comes_back_into_the_shared_directory()
    {
        var from = TestImages.Store(FlashcardPackageFixture.NewImagesDirectory());
        var to = TestImages.Store(FlashcardPackageFixture.NewImagesDirectory());
        var assetId = await from.SaveAsync(new MemoryStream([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 6]));
        await using var source = new FlashcardStoreHarness(Now);
        await source.SeedDeckAsync();
        var path = Path.Combine(from.Directory, assetId);
        await source.FactService.SaveFactAsync(new FlashcardFactDraft(
            null, "deck-1", FlashcardCardType.BasicId,
            new Dictionary<string, string> { ["front"] = "Q", ["back"] = "A" },
            new Dictionary<string, IReadOnlyList<FlashcardAttachment>>
            {
                ["front"] = [new FlashcardAttachment("a1", FlashcardAttachment.FrontSide, path, "a.png", 9)],
            },
            []));

        var package = await FlashcardPackageFixture.Handler(source, images: from).ExportAsync(FlashcardPackageFixture.ExportContext());
        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target, images: to).ImportAsync(FlashcardPackageFixture.ImportContext(package));

        Assert.Equal(["assets/images/" + assetId], package.Files.Keys.Where(k => k.StartsWith("assets/", StringComparison.Ordinal)));
        var restored = Path.Combine(to.Directory, assetId);
        Assert.True(FlashcardAssetReferences.Contains(await FlashcardAssetReferences.CollectReferencedPathsAsync(target.Store), restored));
        Assert.True(File.Exists(restored));
    }

    [Fact]
    public async Task A_cloze_card_comes_back_still_made_of_the_material_it_was_made_of()
    {
        await using var source = await SeededCollectionAsync();
        var sourceCards = await ClozeCardsAsync(source);
        Assert.Equal(2, sourceCards.Count);

        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(package));

        var restored = await ClozeCardsAsync(target);
        Assert.Equal(2, restored.Count);
        Assert.Single(restored.Select(c => c.FactId).Distinct(StringComparer.Ordinal));
        Assert.Equal(
            sourceCards.Select(c => c.FactId).Distinct(StringComparer.Ordinal),
            restored.Select(c => c.FactId).Distinct(StringComparer.Ordinal));
        Assert.Equal(
            sourceCards.Select(c => c.LayoutKey).Order(StringComparer.Ordinal),
            restored.Select(c => c.LayoutKey).Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task A_backup_carries_the_scheduling_profile_the_deck_was_studied_under()
    {
        await using var source = await SeededCollectionAsync();

        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(package));

        var deck = Assert.Single(await LibraryOf(target).ListDecksAsync());
        Assert.Equal("preset-intense", deck.Header.PresetId);
        var preset = await target.Store.ReadAsync((conn, ct) => target.Presets.GetAsync(conn, "preset-intense", ct));
        Assert.NotNull(preset);
        Assert.Equal(60, preset!.NewPerDay);
        Assert.Equal(0.95, preset.DesiredRetention);
        Assert.Equal(3, preset.LeechThreshold);
        Assert.Equal(FlashcardLeechAction.Suspend, preset.LeechAction);
    }

    [Fact]
    public async Task A_backup_carries_the_card_type_its_material_is_filled_into()
    {
        await using var source = await SeededCollectionAsync();

        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(package));

        var custom = await target.Store.ReadAsync((conn, ct) => target.CardTypes.GetAsync(conn, "type-terms", ct));
        Assert.NotNull(custom);
        Assert.Equal("Terms", custom!.Name);
        Assert.Equal(2, custom.Layouts.Count);
        Assert.Contains(custom.Fields, f => f.Id == "term" && f.Name == "Term");
    }

    [Fact]
    public async Task A_backup_carries_the_review_history_and_the_daily_counters()
    {
        await using var source = await SeededCollectionAsync();

        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(package));

        var reviews = await target.Store.ReadAsync((conn, ct) => target.Reviews.ListAllForDeckAsync(conn, "deck-1", ct));
        Assert.Equal(2, reviews.Count);
        Assert.Equal(FlashcardReviewGrade.Good, reviews[0].Grade);
        Assert.Equal(FlashcardReviewGrade.Again, reviews[1].Grade);
        Assert.Equal(FlashcardFsrsState.Review, reviews[0].StateBefore);

        var stats = await target.Store.ReadAsync((conn, ct) => target.DailyStats.ListAllForDeckAsync(conn, "deck-1", ct));
        var day = Assert.Single(stats);
        Assert.Equal("2026-03-03", day.Date);
        Assert.Equal(3, day.NewIntroduced);
        Assert.Equal(11, day.ReviewsDone);
    }

    [Fact]
    public async Task A_backup_keeps_imported_history_apart_from_history_answered_here()
    {
        await using var source = await SeededCollectionAsync();
        var importedSession = FlashcardImportedReviews.NewSessionId();
        var studiedCardId = (await source.Store.ReadAsync(
            (conn, ct) => source.Reviews.ListAllForDeckAsync(conn, "deck-1", ct)))[0].CardId;
        await source.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await source.Reviews.AppendAsync(conn, tx, new FlashcardReviewLog(
                FlashcardReviewLog.Unassigned, studiedCardId, "deck-1", importedSession, FlashcardReviewGrade.Hard,
                Now.AddDays(-5), 2.0, 4.0, 18.0, 5.5, FlashcardFsrsState.Review, FlashcardFsrsState.Review,
                FlashcardReviewOrigin.Imported), ct);
        });

        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(package));

        var restored = await target.Store.ReadAsync((conn, ct) => target.Reviews.ListAllForDeckAsync(conn, "deck-1", ct));
        Assert.Equal(3, restored.Count);
        Assert.Equal(["session-1", "session-2", importedSession], restored.Select(r => r.SessionId));
        Assert.Equal(FlashcardReviewOrigin.Studied, restored[0].Origin);
        Assert.Equal(FlashcardReviewOrigin.Studied, restored[1].Origin);
        Assert.Equal(FlashcardReviewOrigin.Imported, restored[2].Origin);
        Assert.Equal(FlashcardReviewGrade.Hard, restored[2].Grade);
    }

    [Fact]
    public async Task A_review_with_no_recorded_origin_comes_back_as_answered_here()
    {
        var exported = new MnemoPayloadExportData
        {
            ItemCount = 1,
            SchemaVersion = 3,
            Files = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase)
            {
                ["flashcards.db"] = PayloadWithoutReviewOriginBytes(),
            },
        };

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        var result = await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(exported));

        Assert.Equal(1, result.ImportedCount);
        var review = Assert.Single(await target.Store.ReadAsync(
            (conn, ct) => target.Reviews.ListAllForDeckAsync(conn, "deck-before-origins", ct)));
        Assert.Equal(FlashcardReviewOrigin.Studied, review.Origin);
        Assert.Equal(FlashcardReviewGrade.Good, review.Grade);
        Assert.Equal("session-old", review.SessionId);
    }

    [Fact]
    public async Task An_export_carries_the_material_but_not_how_its_author_answered_it()
    {
        await using var source = await SeededCollectionAsync();

        var package = await FlashcardPackageFixture.Handler(source)
            .ExportAsync(FlashcardPackageFixture.ExportContext(MnemoPackageKinds.Export));

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(package));

        Assert.Empty(await target.Store.ReadAsync((conn, ct) => target.Reviews.ListAllForDeckAsync(conn, "deck-1", ct)));
        Assert.Empty(await target.Store.ReadAsync((conn, ct) => target.DailyStats.ListAllForDeckAsync(conn, "deck-1", ct)));
        Assert.Equal(2, (await ClozeCardsAsync(target)).Count);
    }

    [Fact]
    public async Task Replacing_with_the_same_backup_lands_the_same_collection_rather_than_a_second_copy()
    {
        await using var h = await SeededCollectionAsync();
        var before = await ReadCollectionAsync(h);
        var package = await FlashcardPackageFixture.Handler(h).ExportAsync(FlashcardPackageFixture.ExportContext());

        var first = await FlashcardPackageFixture.Handler(h)
            .ImportAsync(FlashcardPackageFixture.ImportContext(package, ImportConflictPolicy.Replace));
        var second = await FlashcardPackageFixture.Handler(h)
            .ImportAsync(FlashcardPackageFixture.ImportContext(package, ImportConflictPolicy.Replace));

        Assert.Equal(1, first.ImportedCount);
        Assert.Equal(1, second.ImportedCount);
        Assert.Equal(0, first.DuplicatedCount);
        Assert.Equal(0, second.DuplicatedCount);
        Assert.Equal(before, await ReadCollectionAsync(h));
    }

    [Fact]
    public async Task Replacing_a_deck_takes_out_the_cards_the_package_does_not_carry()
    {
        await using var h = await SeededCollectionAsync();
        var package = await FlashcardPackageFixture.Handler(h).ExportAsync(FlashcardPackageFixture.ExportContext());

        var cards = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);
        await cards.CreateCardsAsync("deck-1", new[]
        {
            new FlashcardCardDraft("deck-1", FlashcardType.Classic, "written after the backup", "gone", [], []),
        });

        await FlashcardPackageFixture.Handler(h)
            .ImportAsync(FlashcardPackageFixture.ImportContext(package, ImportConflictPolicy.Replace));

        var page = await cards.ListCardsAsync(new FlashcardCardQuery("deck-1", Limit: 200));
        Assert.DoesNotContain(page.Items, view => view.Card.Front == "written after the backup");
    }

    [Fact]
    public async Task Replacing_leaves_a_deck_the_package_never_carried_alone()
    {
        await using var h = await SeededCollectionAsync();
        var package = await FlashcardPackageFixture.Handler(h).ExportAsync(FlashcardPackageFixture.ExportContext());

        var library = LibraryOf(h);
        var foreignDeck = await library.CreateDeckAsync("Not in the package");
        var cards = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);
        await cards.CreateCardsAsync(foreignDeck.Id, new[]
        {
            new FlashcardCardDraft(foreignDeck.Id, FlashcardType.Classic, "outside the package", "still here", [], []),
        });
        var before = await ReadDeckAsync(h, foreignDeck.Id);

        var result = await FlashcardPackageFixture.Handler(h)
            .ImportAsync(FlashcardPackageFixture.ImportContext(package, ImportConflictPolicy.Replace));

        Assert.Equal(1, result.ImportedCount);
        var decks = await library.ListDecksAsync();
        Assert.Contains(decks, d => d.Id == foreignDeck.Id);
        Assert.Equal(before, await ReadDeckAsync(h, foreignDeck.Id));
    }

    [Fact]
    public async Task Keeping_both_copies_a_collection_beside_itself_without_touching_the_original()
    {
        await using var h = await SeededCollectionAsync();
        var before = await ReadCollectionAsync(h);
        var package = await FlashcardPackageFixture.Handler(h).ExportAsync(FlashcardPackageFixture.ExportContext());

        var result = await FlashcardPackageFixture.Handler(h)
            .ImportAsync(FlashcardPackageFixture.ImportContext(package, ImportConflictPolicy.KeepBoth));

        Assert.Equal(1, result.ImportedCount);
        var decks = await LibraryOf(h).ListDecksAsync();
        Assert.Equal(2, decks.Count);
        Assert.Contains(decks, d => d.Id == "deck-1");
        var original = await ReadDeckAsync(h, "deck-1");
        Assert.Equal(before, original);
    }

    [Fact]
    public async Task A_package_from_a_newer_build_is_refused_with_a_warning_the_reader_can_read()
    {
        await using var h = await SeededCollectionAsync();
        var package = await FlashcardPackageFixture.Handler(h).ExportAsync(FlashcardPackageFixture.ExportContext());

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        var result = await FlashcardPackageFixture.Handler(target)
            .ImportAsync(FlashcardPackageFixture.ImportContext(package, schemaVersion: package.SchemaVersion + 1));

        Assert.Equal(0, result.ImportedCount);
        var warning = Assert.Single(result.Warnings);
        Assert.Equal("FlashcardsPackageTooNew", warning.Key);
        Assert.Equal((package.SchemaVersion + 1).ToString(), warning.Params["packageVersion"]);
        Assert.Equal(package.SchemaVersion.ToString(), warning.Params["supportedVersion"]);
        Assert.Empty(await LibraryOf(target).ListDecksAsync());
    }

    [Fact]
    public async Task A_package_in_the_previous_format_still_imports()
    {
        var files = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase)
        {
            ["flashcards.db"] = LegacyPayloadBytes(),
        };
        var exported = new MnemoPayloadExportData { ItemCount = 1, SchemaVersion = 2, Files = files };

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        var result = await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(exported));

        Assert.Equal(1, result.ImportedCount);
        var deck = Assert.Single(await LibraryOf(target).ListDecksAsync());
        Assert.Equal("Legacy", deck.Name);
        Assert.Equal(FlashcardPreset.StandardPresetId, deck.Header.PresetId);

        var cards = new FlashcardCardService(target.Store, target.Cards, target.Schedules, target.Facts, target.Clock);
        var page = await cards.ListCardsAsync(new FlashcardCardQuery("legacy-deck"));
        var view = Assert.Single(page.Items);
        Assert.Equal("Old question", view.Card.Front);
        Assert.Equal(FlashcardFsrsState.Review, view.Schedule.FsrsState);
    }

    [Fact]
    public async Task A_card_naming_material_with_no_layout_lands_as_a_card_of_its_own()
    {
        var snapshot = new FlashcardPayloadSnapshot();
        snapshot.Facts.Add(new FactSnapshotDto
        {
            Id = "fact-1",
            DeckId = "deck-9",
            TypeId = FlashcardCardType.BasicId,
            Values = new Dictionary<string, string> { ["front"] = "Q", ["back"] = "A" },
        });
        snapshot.Decks.Add(new DeckSnapshotDto
        {
            Id = "deck-9",
            Name = "Hand edited",
            Cards =
            [
                new CardSnapshotDto { Id = "card-1", DeckId = "deck-9", Front = "Q", Back = "A", FactId = "fact-1" },
            ],
        });

        var exported = new MnemoPayloadExportData
        {
            ItemCount = 1,
            SchemaVersion = 3,
            Files = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase)
            {
                ["flashcards.db"] = FlashcardPayloadDatabase.Write(snapshot),
            },
        };

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        var result = await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(exported));

        Assert.Equal(1, result.ImportedCount);
        var card = await target.Store.ReadAsync((conn, ct) => target.Cards.GetAsync(conn, "card-1", ct));
        Assert.NotNull(card);
        Assert.Null(card!.FactId);
        Assert.Null(card.LayoutKey);
    }

    [Fact]
    public async Task Opening_a_package_says_what_is_already_here_and_what_replacing_would_destroy()
    {
        await using var source = await SeededCollectionAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(package));

        var cards = new FlashcardCardService(target.Store, target.Cards, target.Schedules, target.Facts, target.Clock);
        await cards.CreateCardsAsync("deck-1", new[]
        {
            new FlashcardCardDraft("deck-1", FlashcardType.Classic, "only here", "gone on replace", [], []),
        });
        await LibraryOf(target).CreateDeckAsync("Not in the package");

        var evidence = await FlashcardPackageFixture.Handler(target)
            .InspectAsync(FlashcardPackageFixture.ImportContext(package));

        Assert.True(evidence.CanRead);
        Assert.Equal(1, evidence.InPackage);
        Assert.Equal(1, evidence.AlreadyHere);
        Assert.Equal(0, evidence.NewHere);
        Assert.Equal(1, evidence.MissingFromPackage);
        Assert.Equal(1, evidence.ReplaceWouldDiscard);
    }

    [Fact]
    public async Task Opening_a_package_from_a_newer_build_counts_nothing_and_says_why()
    {
        await using var h = await SeededCollectionAsync();
        var package = await FlashcardPackageFixture.Handler(h).ExportAsync(FlashcardPackageFixture.ExportContext());

        var evidence = await FlashcardPackageFixture.Handler(h)
            .InspectAsync(FlashcardPackageFixture.ImportContext(package, schemaVersion: package.SchemaVersion + 1));

        Assert.False(evidence.CanRead);
        Assert.Equal(package.SchemaVersion + 1, evidence.PayloadVersion);
        Assert.Equal(package.SchemaVersion, evidence.SupportedPayloadVersion);
        Assert.Equal(0, evidence.InPackage);
    }

    private static async Task<FlashcardStoreHarness> SeededCollectionAsync()
    {
        var harness = new FlashcardStoreHarness(Now);
        await harness.Store.InitializeAsync();

        await harness.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await harness.Presets.UpsertAsync(conn, tx, FlashcardPreset.CreateStandard(Now) with
            {
                Id = "preset-intense",
                Name = "Intense",
                NewPerDay = 60,
                DesiredRetention = 0.95,
                LeechThreshold = 3,
                LeechAction = FlashcardLeechAction.Suspend,
                Weights = new[] { 0.4, 1.1, 3.2 },
            }, ct);
            await harness.Decks.UpsertAsync(conn, tx, new FlashcardDeckHeader(
                "deck-1", null, "preset-intense", "Pharmacology", "Second year", ["exam"], 0, Now.AddDays(-1),
                null, Now.AddDays(-30), Now.AddDays(-1)), ct);
            await harness.CardTypes.UpsertAsync(conn, tx, new FlashcardCardType(
                Id: "type-terms",
                Name: "Terms",
                IsBuiltIn: false,
                Fields: [new FlashcardField("term", "Term"), new FlashcardField("meaning", "Meaning")],
                SortFieldId: "term",
                Layouts:
                [
                    new FlashcardLayout("recognition", "Recognition", "{{Term}}", "{{Meaning}}"),
                    new FlashcardLayout("recall", "Recall", "{{Meaning}}", "{{Term}}"),
                ],
                CreatedAt: Now.AddDays(-30),
                UpdatedAt: Now.AddDays(-30)), ct);
        });

        var terms = await harness.FactService.SaveFactAsync(new FlashcardFactDraft(
            null, "deck-1", "type-terms",
            new Dictionary<string, string> { ["term"] = "Amiodarone", ["meaning"] = "Class III" },
            new Dictionary<string, IReadOnlyList<FlashcardAttachment>>(), ["drugs"]));
        await harness.FactService.SaveFactAsync(new FlashcardFactDraft(
            null, "deck-1", FlashcardCardType.ClozeId,
            new Dictionary<string, string> { ["text"] = "{{c1::Amiodarone}} is {{c2::class III}}.", ["extra"] = "Antiarrhythmic" },
            new Dictionary<string, IReadOnlyList<FlashcardAttachment>>(), []));

        var studied = terms.Cards[0];
        await harness.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await harness.Schedules.UpsertAsync(conn, tx, new FlashcardSchedule(
                studied.Id, Now.AddDays(9), 41.5, 5.25, 4, 1, FlashcardFsrsState.Review, 2, Now.AddDays(-1),
                Now.AddDays(-3),
                ReviewUid.For(studied.Id, Now.AddDays(-1), FlashcardReviewGrade.Again, FlashcardReviewOrigin.Studied)), ct);
            await harness.Reviews.AppendAsync(conn, tx, new FlashcardReviewLog(
                FlashcardReviewLog.Unassigned, studied.Id, "deck-1", "session-1", FlashcardReviewGrade.Good,
                Now.AddDays(-2), 3.0, 4.0, 30.1, 5.0, FlashcardFsrsState.Review, FlashcardFsrsState.Review), ct);
            await harness.Reviews.AppendAsync(conn, tx, new FlashcardReviewLog(
                FlashcardReviewLog.Unassigned, studied.Id, "deck-1", "session-2", FlashcardReviewGrade.Again,
                Now.AddDays(-1), 1.0, 4.0, 12.4, 6.1, FlashcardFsrsState.Review, FlashcardFsrsState.Relearning), ct);
            await harness.DailyStats.IncrementAsync(conn, tx, "deck-1", "2026-03-03", 3, 11, ct);
        });

        return harness;
    }

    private static FlashcardLibraryService LibraryOf(FlashcardStoreHarness h) =>
        new(h.Store, h.Folders, h.Decks, h.Cards, h.Facts, h.Schedules, h.Reviews, h.DailyStats, h.Presets, h.Clock);

    private static Task<string> ReadCollectionAsync(FlashcardStoreHarness h) => ReadDeckAsync(h, "deck-1");

    private static async Task<string> ReadDeckAsync(FlashcardStoreHarness h, string deckId)
    {
        var lines = new List<string>();
        var deck = await h.Store.ReadAsync((conn, ct) => h.Decks.GetHeaderAsync(conn, deckId, ct));
        lines.Add($"deck {deck!.Id} {deck.Name} preset={deck.PresetId} tags={string.Join(",", deck.Tags)}");

        var cards = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);
        var page = await cards.ListCardsAsync(new FlashcardCardQuery(deckId, Limit: 500));
        foreach (var view in page.Items.OrderBy(v => v.Card.Id, StringComparer.Ordinal))
        {
            lines.Add(
                $"card {view.Card.Id} fact={view.Card.FactId} layout={view.Card.LayoutKey} " +
                $"front={view.Card.Front} back={view.Card.Back} state={view.Card.State} " +
                $"due={view.Schedule.DueDate:O} stability={view.Schedule.Stability} difficulty={view.Schedule.Difficulty} " +
                $"reps={view.Schedule.Reps} lapses={view.Schedule.Lapses} fsrs={view.Schedule.FsrsState} " +
                $"step={view.Schedule.LearningStepIndex} lastReviewed={view.Schedule.LastReviewedAt?.ToString("O")} " +
                $"buried={view.Schedule.BuriedUntil?.ToString("O")} lastReviewUid={view.Schedule.LastReviewUid}");
        }

        var facts = await h.Store.ReadAsync((conn, ct) => h.Facts.ListByDeckAsync(conn, deckId, ct));
        foreach (var fact in facts.OrderBy(f => f.Id, StringComparer.Ordinal))
        {
            var values = string.Join(";", fact.Values.OrderBy(v => v.Key, StringComparer.Ordinal).Select(v => $"{v.Key}={v.Value}"));
            lines.Add($"fact {fact.Id} type={fact.TypeId} tags={string.Join(",", fact.Tags)} {values}");
        }

        var reviews = await h.Store.ReadAsync((conn, ct) => h.Reviews.ListAllForDeckAsync(conn, deckId, ct));
        foreach (var review in reviews)
            lines.Add(
                $"review {review.Id} card={review.CardId} grade={review.Grade} before={review.StateBefore} " +
                $"at={review.ReviewedAt:O} after={review.StateAfter} elapsed={review.ElapsedDays} " +
                $"scheduled={review.ScheduledDays} stabilityAfter={review.StabilityAfter} difficultyAfter={review.DifficultyAfter} uid={review.Uid}");

        var stats = await h.Store.ReadAsync((conn, ct) => h.DailyStats.ListAllForDeckAsync(conn, deckId, ct));
        foreach (var stat in stats)
            lines.Add($"day {stat.Date} new={stat.NewIntroduced} reviews={stat.ReviewsDone}");

        return string.Join("\n", lines);
    }

    private static async Task<IReadOnlyList<Flashcard>> ClozeCardsAsync(FlashcardStoreHarness h)
    {
        var cards = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);
        var page = await cards.ListCardsAsync(new FlashcardCardQuery("deck-1", Limit: 500));
        return page.Items
            .Select(v => v.Card)
            .Where(c => c.LayoutKey is not null && c.LayoutKey.StartsWith('c') && c.LayoutKey.Length == 2)
            .ToList();
    }

    private static byte[] PayloadWithoutReviewOriginBytes()
    {
        var tempPath = Path.Combine(Path.GetTempPath(), $"mnemo-no-origin-{Guid.NewGuid():N}.db");
        try
        {
            using (var connection = new SqliteConnection($"Data Source={tempPath};Pooling=False"))
            {
                connection.Open();
                using (var create = connection.CreateCommand())
                {
                    create.CommandText = """
                        CREATE TABLE Decks (DeckId TEXT PRIMARY KEY, Json TEXT NOT NULL);
                        CREATE TABLE Reviews (ReviewId INTEGER PRIMARY KEY, Json TEXT NOT NULL);
                        """;
                    create.ExecuteNonQuery();
                }

                var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
                var deck = new
                {
                    id = "deck-before-origins",
                    name = "Before origins",
                    tags = Array.Empty<string>(),
                    cards = new[]
                    {
                        new
                        {
                            id = "card-before-origins",
                            deckId = "deck-before-origins",
                            front = "Q",
                            back = "A",
                            type = 0,
                            dueDate = Now.AddDays(2),
                            fsrsState = 2,
                        },
                    },
                };

                var review = new
                {
                    id = 7L,
                    cardId = "card-before-origins",
                    deckId = "deck-before-origins",
                    sessionId = "session-old",
                    grade = (int)FlashcardReviewGrade.Good,
                    reviewedAt = Now.AddDays(-6),
                    elapsedDays = 3.0,
                    scheduledDays = 4.0,
                    stabilityAfter = 22.5,
                    difficultyAfter = 5.1,
                    stateBefore = (int)FlashcardFsrsState.Review,
                    stateAfter = (int)FlashcardFsrsState.Review,
                };

                Insert(connection, "INSERT INTO Decks (DeckId, Json) VALUES ($id, $json)", "deck-before-origins", JsonSerializer.Serialize(deck, options));
                Insert(connection, "INSERT INTO Reviews (ReviewId, Json) VALUES ($id, $json)", 7L, JsonSerializer.Serialize(review, options));
            }

            return File.ReadAllBytes(tempPath);
        }
        finally
        {
            if (File.Exists(tempPath))
            {
                try { File.Delete(tempPath); } catch (IOException) { }
            }
        }
    }

    private static void Insert(SqliteConnection connection, string sql, object id, string json)
    {
        using var insert = connection.CreateCommand();
        insert.CommandText = sql;
        insert.Parameters.AddWithValue("$id", id);
        insert.Parameters.AddWithValue("$json", json);
        insert.ExecuteNonQuery();
    }

    private static byte[] LegacyPayloadBytes()
    {
        var tempPath = Path.Combine(Path.GetTempPath(), $"mnemo-legacy-{Guid.NewGuid():N}.db");
        try
        {
            using (var connection = new SqliteConnection($"Data Source={tempPath};Pooling=False"))
            {
                connection.Open();
                using (var create = connection.CreateCommand())
                {
                    create.CommandText = """
                        CREATE TABLE Decks (DeckId TEXT PRIMARY KEY, Json TEXT NOT NULL);
                        CREATE TABLE Folders (FolderId TEXT PRIMARY KEY, Json TEXT NOT NULL);
                        """;
                    create.ExecuteNonQuery();
                }

                var deck = new
                {
                    id = "legacy-deck",
                    name = "Legacy",
                    tags = Array.Empty<string>(),
                    retentionScore = 80,
                    schedulingAlgorithm = 1,
                    cards = new[]
                    {
                        new
                        {
                            id = "legacy-card",
                            deckId = "legacy-deck",
                            front = "Old question",
                            back = "Old answer",
                            type = 0,
                            tags = Array.Empty<string>(),
                            dueDate = Now.AddDays(4),
                            stability = 9.5,
                            difficulty = 5.5,
                            reviewCount = 3,
                            lapseCount = 1,
                            fsrsState = 2,
                            state = 0,
                            isFlagged = false,
                        },
                    },
                };

                using var insert = connection.CreateCommand();
                insert.CommandText = "INSERT INTO Decks (DeckId, Json) VALUES ($id, $json)";
                insert.Parameters.AddWithValue("$id", "legacy-deck");
                insert.Parameters.AddWithValue("$json", JsonSerializer.Serialize(deck, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
                insert.ExecuteNonQuery();
            }

            return File.ReadAllBytes(tempPath);
        }
        finally
        {
            if (File.Exists(tempPath))
            {
                try { File.Delete(tempPath); } catch (IOException) { }
            }
        }
    }
}
