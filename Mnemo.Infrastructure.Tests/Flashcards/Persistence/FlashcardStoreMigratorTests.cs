using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Enums;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Tests.Widgets;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards.Persistence;

public sealed class FlashcardStoreMigratorTests
{
    private const string LegacyKey = "flashcards.state.v2";
    private const string BackupKey = "flashcards.state.v2.migrated-backup";
    private const string SkippedKey = "flashcards.state.v2.skipped";

    [Fact]
    public async Task Migrate_MovesFoldersDecksCards_AndPreservesFsrsState()
    {
        await using var h = new FlashcardStoreHarness();
        var storage = new SqliteStorageProvider(new TestLogger(), h.DatabasePath);
        var now = DateTimeOffset.UtcNow;
        await storage.SaveAsync(LegacyKey, BuildLegacyBlob(now));

        var migrator = CreateMigrator(h);
        await migrator.MigrateAsync();

        var preset = await h.Store.ReadAsync((c, ct) => h.Presets.GetAsync(c, FlashcardPreset.StandardPresetId, ct));
        Assert.NotNull(preset);

        var folders = await h.Store.ReadAsync((c, ct) => h.Folders.ListAsync(c, ct));
        var decks = await h.Store.ReadAsync((c, ct) => h.Decks.ListHeadersAsync(c, ct));
        Assert.Single(folders);
        Assert.Equal(2, decks.Count);

        var fsrsCard = await h.Store.ReadAsync((c, ct) => h.Schedules.GetAsync(c, "c1", ct));
        Assert.NotNull(fsrsCard);
        Assert.Equal(FlashcardFsrsState.Review, fsrsCard!.FsrsState);
        Assert.Equal(3, fsrsCard.Reps);
        Assert.Equal(5, fsrsCard.Stability);

        var sm2Card = await h.Store.ReadAsync((c, ct) => h.Schedules.GetAsync(c, "c3", ct));
        Assert.NotNull(sm2Card);
        Assert.Equal(FlashcardFsrsState.New, sm2Card!.FsrsState);
    }

    [Fact]
    public async Task Migrate_ReplaysOnlyReviewSessions_IntoReviewLog()
    {
        await using var h = new FlashcardStoreHarness();
        var storage = new SqliteStorageProvider(new TestLogger(), h.DatabasePath);
        await storage.SaveAsync(LegacyKey, BuildLegacyBlob(DateTimeOffset.UtcNow));

        await CreateMigrator(h).MigrateAsync();

        var reviewCount = await h.Store.ReadAsync((c, ct) => h.Reviews.CountForDeckAsync(c, "d1", ct));
        Assert.Equal(1, reviewCount);
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    [InlineData(false, true)]
    [InlineData(true, true)]
    public async Task A_failed_archive_or_retirement_keeps_the_legacy_source(bool existingDeck, bool failDelete)
    {
        await using var h = new FlashcardStoreHarness();
        var storage = new SqliteStorageProvider(new TestLogger(), h.DatabasePath);
        Assert.True((await storage.SaveAsync(LegacyKey, BuildLegacyBlob(h.Time.GetUtcNow()))).IsSuccess);
        if (existingDeck)
            await h.SeedDeckAsync("local");

        await h.Store.WriteAsync(async (connection, transaction, ct) =>
        {
            await using var command = connection.CreateCommand();
            command.Transaction = transaction;
            command.CommandText = failDelete
                ? "CREATE TRIGGER FailRetire BEFORE DELETE ON Storage BEGIN SELECT RAISE(ABORT, 'retire refused'); END;"
                : "CREATE TRIGGER FailArchive BEFORE INSERT ON Storage BEGIN SELECT RAISE(ABORT, 'archive refused'); END;";
            await command.ExecuteNonQueryAsync(ct);
        });

        var failure = await Assert.ThrowsAnyAsync<Exception>(() => CreateMigrator(h).MigrateAsync());
        Assert.Contains(failDelete ? "retire refused" : "archive refused", failure.ToString());
        Assert.True((await storage.LoadAsync<object>(LegacyKey)).IsSuccess);
        Assert.False((await storage.LoadAsync<object>(existingDeck ? SkippedKey : BackupKey)).IsSuccess);
        var decks = await h.Store.ReadAsync((c, ct) => h.Decks.ListHeadersAsync(c, ct));
        Assert.Equal(existingDeck ? 1 : 0, decks.Count);
    }

    [Fact]
    public async Task Migrate_LeavesBackup_AndRetiresOriginalKey()
    {
        await using var h = new FlashcardStoreHarness();
        var storage = new SqliteStorageProvider(new TestLogger(), h.DatabasePath);
        await storage.SaveAsync(LegacyKey, BuildLegacyBlob(DateTimeOffset.UtcNow));

        await CreateMigrator(h).MigrateAsync();

        Assert.False((await storage.LoadAsync<object>(LegacyKey)).IsSuccess);
        Assert.True((await storage.LoadAsync<object>(BackupKey)).IsSuccess);
    }

    [Fact]
    public async Task Migrate_IsIdempotent_WhenRunTwice()
    {
        await using var h = new FlashcardStoreHarness();
        var storage = new SqliteStorageProvider(new TestLogger(), h.DatabasePath);
        await storage.SaveAsync(LegacyKey, BuildLegacyBlob(DateTimeOffset.UtcNow));

        var migrator = CreateMigrator(h);
        await migrator.MigrateAsync();
        await migrator.MigrateAsync();

        var decks = await h.Store.ReadAsync((c, ct) => h.Decks.ListHeadersAsync(c, ct));
        var reviewCount = await h.Store.ReadAsync((c, ct) => h.Reviews.CountForDeckAsync(c, "d1", ct));
        Assert.Equal(2, decks.Count);
        Assert.Equal(1, reviewCount);
    }

    [Fact]
    public async Task Migrate_GivesEveryImportedCard_TheMaterialItCameFrom()
    {
        await using var h = new FlashcardStoreHarness();
        var storage = new SqliteStorageProvider(new TestLogger(), h.DatabasePath);
        await storage.SaveAsync(LegacyKey, BuildLegacyBlob(DateTimeOffset.UtcNow));

        await CreateMigrator(h).MigrateAsync();

        foreach (var cardId in new[] { "c1", "c2", "c3" })
        {
            var card = await h.Store.ReadAsync((c, ct) => h.Cards.GetAsync(c, cardId, ct));
            Assert.NotNull(card);
            Assert.NotNull(card!.FactId);
            Assert.Equal(FlashcardCardType.RecognitionLayoutId, card.LayoutKey);

            var fact = await h.Store.ReadAsync((c, ct) => h.Facts.GetAsync(c, card.FactId!, ct));
            Assert.NotNull(fact);
            Assert.Equal(FlashcardCardType.BasicId, fact!.TypeId);
            Assert.Equal(card.DeckId, fact.DeckId);
            Assert.Equal(card.Front, fact.Value(FlashcardCardType.BasicFrontFieldId));
            Assert.Equal(card.Back, fact.Value(FlashcardCardType.BasicBackFieldId));
        }
    }

    [Fact]
    public async Task Migrate_SplitsAnImportedClozeCard_IntoOneCardPerDeletion()
    {
        await using var h = new FlashcardStoreHarness();
        var storage = new SqliteStorageProvider(new TestLogger(), h.DatabasePath);
        await storage.SaveAsync(LegacyKey, BuildLegacyClozeBlob(DateTimeOffset.UtcNow));

        await CreateMigrator(h).MigrateAsync();

        var cards = await h.Store.ReadAsync((c, ct) => h.Cards.ListByDeckAsync(c, "d1", ct));
        Assert.Equal(2, cards.Count);

        var first = cards.Single(c => c.LayoutKey == "c1");
        var second = cards.Single(c => c.LayoutKey == "c2");
        Assert.Equal("card-1", first.Id);
        Assert.Equal(first.FactId, second.FactId);
        Assert.Equal("[…] is a class III antiarrhythmic.", first.Front);

        var fact = await h.Store.ReadAsync((c, ct) => h.Facts.GetAsync(c, first.FactId!, ct));
        Assert.Equal(FlashcardCardType.ClozeId, fact!.TypeId);
        Assert.Equal(
            "{{c1::Amiodarone}} is a class {{c2::III}} antiarrhythmic.",
            fact.Value(FlashcardCardType.ClozeTextFieldId));
    }

    [Fact]
    public async Task Migrate_RunTwice_LeavesTheImportedMaterialExactlyAsItWas()
    {
        await using var h = new FlashcardStoreHarness();
        var storage = new SqliteStorageProvider(new TestLogger(), h.DatabasePath);
        await storage.SaveAsync(LegacyKey, BuildLegacyClozeBlob(DateTimeOffset.UtcNow));

        var migrator = CreateMigrator(h);
        await migrator.MigrateAsync();
        var first = await MaterialShapeAsync(h);

        await migrator.MigrateAsync();

        Assert.Equal(first, await MaterialShapeAsync(h));
    }

    [Fact]
    public async Task Applying_the_material_step_again_after_an_import_adds_nothing()
    {
        await using var h = new FlashcardStoreHarness();
        var storage = new SqliteStorageProvider(new TestLogger(), h.DatabasePath);
        await storage.SaveAsync(LegacyKey, BuildLegacyClozeBlob(DateTimeOffset.UtcNow));

        await CreateMigrator(h).MigrateAsync();
        var before = await MaterialShapeAsync(h);

        await h.Store.WriteAsync((conn, tx, ct) =>
            FlashcardFactBackfill.ApplyAsync(new FlashcardMigrationContext(conn, tx, h.Time, ct)));

        Assert.Equal(before, await MaterialShapeAsync(h));
    }

    private static async Task<IReadOnlyList<string>> MaterialShapeAsync(FlashcardStoreHarness h)
    {
        var cards = await h.Store.ReadAsync((c, ct) => h.Cards.ListByDeckAsync(c, "d1", ct));
        return cards.Select(c => $"{c.Id}|{c.FactId}|{c.LayoutKey}").Order().ToList();
    }

    [Fact]
    public async Task Migrate_SkipsTheBlob_WhenARestoredBackupBringsItWithoutTheMarker()
    {
        await using var h = new FlashcardStoreHarness();
        var storage = new SqliteStorageProvider(new TestLogger(), h.DatabasePath);
        var blob = BuildLegacyBlob(DateTimeOffset.UtcNow);
        await storage.SaveAsync(LegacyKey, blob);
        await CreateMigrator(h).MigrateAsync();

        var tuned = (await h.Store.ReadAsync((c, ct) => h.Presets.GetAsync(c, FlashcardPreset.StandardPresetId, ct)))!
            with { NewPerDay = 7, BuryRelated = !FlashcardPreset.CreateStandard(DateTimeOffset.UtcNow).BuryRelated };
        var edited = (await h.Store.ReadAsync((c, ct) => h.Cards.GetAsync(c, "c1", ct)))! with { Front = "Edited front" };
        await h.Store.WriteAsync(async (c, tx, ct) =>
        {
            await h.Presets.UpsertAsync(c, tx, tuned, ct);
            await h.Cards.UpsertAsync(c, tx, edited, ct);
            await h.Reviews.AppendAsync(c, tx, new FlashcardReviewLog(
                FlashcardReviewLog.Unassigned, "c1", "d1", "later", FlashcardReviewGrade.Good,
                DateTimeOffset.UtcNow, 0, 0, null, null, null, FlashcardFsrsState.Review), ct);
        });
        await storage.DeleteAsync(BackupKey);
        await storage.SaveAsync(LegacyKey, blob);

        await CreateMigrator(h).MigrateAsync();

        var preset = await h.Store.ReadAsync((c, ct) => h.Presets.GetAsync(c, FlashcardPreset.StandardPresetId, ct));
        Assert.Equal(7, preset!.NewPerDay);
        Assert.Equal(tuned.BuryRelated, preset.BuryRelated);
        var card = await h.Store.ReadAsync((c, ct) => h.Cards.GetAsync(c, "c1", ct));
        Assert.Equal("Edited front", card!.Front);
        Assert.Equal(2, await h.Store.ReadAsync((c, ct) => h.Reviews.CountForDeckAsync(c, "d1", ct)));
        Assert.False((await storage.LoadAsync<object>(LegacyKey)).IsSuccess);
        Assert.False((await storage.LoadAsync<object>(BackupKey)).IsSuccess);
        Assert.True((await storage.LoadAsync<object>(SkippedKey)).IsSuccess);
    }

    [Fact]
    public async Task Migrate_SkipsTheBlob_WhenEveryDeckIsInTheTrash()
    {
        await using var h = new FlashcardStoreHarness();
        var storage = new SqliteStorageProvider(new TestLogger(), h.DatabasePath);
        await h.SeedDeckAsync("d1");
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", "d1", "F", "B"), FlashcardSchedule.NewFor("c1", DateTimeOffset.UtcNow));
        await h.Store.WriteAsync(async (c, tx, ct) =>
        {
            for (var i = 0; i < 2; i++)
                await h.Reviews.AppendAsync(c, tx, new FlashcardReviewLog(
                    FlashcardReviewLog.Unassigned, "c1", "d1", "s" + i, FlashcardReviewGrade.Good,
                    DateTimeOffset.UtcNow, 0, 0, null, null, null, FlashcardFsrsState.Review), ct);
            await using var trash = c.CreateCommand();
            trash.Transaction = tx;
            trash.CommandText = "UPDATE FlashcardDecks SET TrashId = 'trash-1' WHERE Id = 'd1';";
            await trash.ExecuteNonQueryAsync(ct);
        });
        await storage.SaveAsync(LegacyKey, BuildLegacyBlob(DateTimeOffset.UtcNow));

        await CreateMigrator(h).MigrateAsync();

        Assert.Equal(2, await h.Store.ReadAsync((c, ct) => h.Reviews.CountForDeckAsync(c, "d1", ct)));
        Assert.True((await storage.LoadAsync<object>(SkippedKey)).IsSuccess);
    }

    [Fact]
    public async Task Migrate_Skip_DoesNotMakeTheCardRepairGiveMaterialToAFactlessCard()
    {
        await using var h = new FlashcardStoreHarness();
        var storage = new SqliteStorageProvider(new TestLogger(), h.DatabasePath);
        await h.SeedDeckAsync("d1");
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", "d1", "F", "B"), FlashcardSchedule.NewFor("c1", DateTimeOffset.UtcNow));
        await storage.SaveAsync(LegacyKey, BuildLegacyBlob(DateTimeOffset.UtcNow));

        await CreateMigrator(h).MigrateAsync();
        await new FlashcardFactlessCardRepair(h.Store, storage, new TestLogger(), h.Time).RepairAsync();

        var card = await h.Store.ReadAsync((c, ct) => h.Cards.GetAsync(c, "c1", ct));
        Assert.Null(card!.FactId);
    }

    [Fact]
    public async Task Migrate_KeepsAnExistingStandardPreset_WhenImportingIntoAnEmptyStore()
    {
        await using var h = new FlashcardStoreHarness();
        var storage = new SqliteStorageProvider(new TestLogger(), h.DatabasePath);
        var tuned = (await h.Store.ReadAsync((c, ct) => h.Presets.GetAsync(c, FlashcardPreset.StandardPresetId, ct)))
            ?? FlashcardPreset.CreateStandard(DateTimeOffset.UtcNow);
        tuned = tuned with { NewPerDay = 9 };
        await h.Store.WriteAsync((c, tx, ct) => h.Presets.UpsertAsync(c, tx, tuned, ct));
        await storage.SaveAsync(LegacyKey, BuildLegacyBlob(DateTimeOffset.UtcNow));

        await CreateMigrator(h).MigrateAsync();

        var preset = await h.Store.ReadAsync((c, ct) => h.Presets.GetAsync(c, FlashcardPreset.StandardPresetId, ct));
        Assert.Equal(9, preset!.NewPerDay);
    }

    [Fact]
    public async Task Migrate_NoOp_WhenNoLegacyBlob()
    {
        await using var h = new FlashcardStoreHarness();
        var storage = new SqliteStorageProvider(new TestLogger(), h.DatabasePath);

        await CreateMigrator(h).MigrateAsync();

        var decks = await h.Store.ReadAsync((c, ct) => h.Decks.ListHeadersAsync(c, ct));
        Assert.Empty(decks);
    }

    [Fact]
    public async Task Migrate_ConvertsEmbeddedImageTokens_IntoAttachments_AndStripsTokenText()
    {
        var tempDir = Path.Combine(Path.GetTempPath(), $"mnemo_migrate_img_{Guid.NewGuid():N}");
        Directory.CreateDirectory(tempDir);
        try
        {
            var imagePath = Path.Combine(tempDir, "cell.png");
            await File.WriteAllBytesAsync(imagePath, new byte[512]);
            var missingPath = Path.Combine(tempDir, "missing.png");

            await using var h = new FlashcardStoreHarness();
            var storage = new SqliteStorageProvider(new TestLogger(), h.DatabasePath);
            var now = DateTimeOffset.UtcNow;
            var blob = BuildLegacyBlobWithImageTokens(now, imagePath, missingPath);
            await storage.SaveAsync(LegacyKey, blob);

            var logger = new CapturingLogger();
            var migrator = new FlashcardStoreMigrator(h.Store, h.Presets, h.Folders, h.Decks, h.Cards, h.Schedules, h.Reviews, logger);
            await migrator.MigrateAsync();

            var card = await h.Store.ReadAsync((c, ct) => h.Cards.GetAsync(c, "c1", ct));
            Assert.NotNull(card);
            Assert.DoesNotContain("![", card!.Front);
            Assert.Equal("What is this cell?", card.Front);
            Assert.Contains("![alt](" + missingPath + ")", card.Back);

            var attachment = Assert.Single(card.Attachments);
            Assert.Equal(FlashcardAttachment.FrontSide, attachment.Side);
            Assert.Equal("cell.png", attachment.DisplayName);
            Assert.Equal(512, attachment.SizeBytes);
            Assert.Equal("a cell", attachment.Caption);

            Assert.Contains(logger.Warnings, w => w.Contains(missingPath));
        }
        finally
        {
            try { Directory.Delete(tempDir, recursive: true); } catch { }
        }
    }

    private static object BuildLegacyClozeBlob(DateTimeOffset now)
    {
        var card = new
        {
            Id = "card-1", DeckId = "d1",
            Front = "{{c1::Amiodarone}} is a class {{c2::III}} antiarrhythmic.",
            Back = "Blocks potassium channels.",
            Type = 1, Tags = Array.Empty<string>(),
            DueDate = now, Stability = (double?)null, Difficulty = (double?)null,
            ReviewCount = (int?)null, LapseCount = (int?)null, LastReviewedAt = (DateTimeOffset?)null,
            FsrsState = (int?)null
        };
        var deck = new
        {
            Id = "d1", Name = "Antiarrhythmics", FolderId = (string?)null, Description = (string?)null,
            Tags = Array.Empty<string>(), LastStudied = (DateTimeOffset?)null, Cards = new[] { card },
            SchedulingAlgorithm = 1
        };

        return new
        {
            Folders = Array.Empty<object>(),
            Decks = new object[] { deck },
            SessionHistory = Array.Empty<object>()
        };
    }

    private static object BuildLegacyBlobWithImageTokens(DateTimeOffset now, string imagePath, string missingPath)
    {
        var c1 = new
        {
            Id = "c1", DeckId = "d1",
            Front = $"What is this cell?\n![a cell]({imagePath}){{align=center}}",
            Back = $"Unit of life ![alt]({missingPath})",
            Type = 0, Tags = Array.Empty<string>(),
            DueDate = now, Stability = (double?)null, Difficulty = (double?)null,
            ReviewCount = (int?)null, LapseCount = (int?)null, LastReviewedAt = (DateTimeOffset?)null,
            FsrsState = (int?)null
        };
        var d1 = new { Id = "d1", Name = "Biology", FolderId = (string?)null, Description = (string?)null, Tags = Array.Empty<string>(), LastStudied = (DateTimeOffset?)null, Cards = new[] { c1 }, SchedulingAlgorithm = 1 };

        return new
        {
            Folders = Array.Empty<object>(),
            Decks = new object[] { d1 },
            SessionHistory = Array.Empty<object>()
        };
    }

    private sealed class CapturingLogger : ILoggerService
    {
        public List<string> Warnings { get; } = new();

        public void Log(LogLevel level, string category, string message, Exception? exception = null)
        {
            if (level == LogLevel.Warning)
                Warnings.Add(message);
        }
    }

    private static FlashcardStoreMigrator CreateMigrator(FlashcardStoreHarness h) =>
        new(h.Store, h.Presets, h.Folders, h.Decks, h.Cards, h.Schedules, h.Reviews, new TestLogger());

    private static object BuildLegacyBlob(DateTimeOffset now)
    {
        var c1 = new
        {
            Id = "c1", DeckId = "d1", Front = "F1", Back = "B1", Type = 0, Tags = Array.Empty<string>(),
            DueDate = now, Stability = (double?)5, Difficulty = (double?)5,
            ReviewCount = (int?)3, LapseCount = (int?)1, LastReviewedAt = (DateTimeOffset?)now.AddDays(-2),
            FsrsState = (int?)2
        };
        var c2 = new
        {
            Id = "c2", DeckId = "d1", Front = "F2", Back = "B2", Type = 1, Tags = Array.Empty<string>(),
            DueDate = now, Stability = (double?)null, Difficulty = (double?)null,
            ReviewCount = (int?)null, LapseCount = (int?)null, LastReviewedAt = (DateTimeOffset?)null,
            FsrsState = (int?)null
        };
        var c3 = new
        {
            Id = "c3", DeckId = "d2", Front = "F3", Back = "B3", Type = 0, Tags = Array.Empty<string>(),
            DueDate = now.AddDays(30), Stability = (double?)null, Difficulty = (double?)null,
            ReviewCount = (int?)null, LapseCount = (int?)null, LastReviewedAt = (DateTimeOffset?)null,
            FsrsState = (int?)null
        };

        var d1 = new { Id = "d1", Name = "Plate Tectonics", FolderId = "f1", Description = (string?)null, Tags = new[] { "geo" }, LastStudied = (DateTimeOffset?)null, Cards = new[] { c1, c2 }, SchedulingAlgorithm = 1 };
        var d2 = new { Id = "d2", Name = "Legacy SM2", FolderId = (string?)null, Description = (string?)null, Tags = Array.Empty<string>(), LastStudied = (DateTimeOffset?)null, Cards = new[] { c3 }, SchedulingAlgorithm = 2 };

        var reviewSession = new
        {
            DeckId = "d1",
            SessionConfig = new { SessionType = 0 },
            CardResults = new[] { new { CardId = "c1", Grade = 3, ReviewedAt = now.AddMinutes(-6) } }
        };
        var cramSession = new
        {
            DeckId = "d1",
            SessionConfig = new { SessionType = 3 },
            CardResults = new[] { new { CardId = "c2", Grade = 1, ReviewedAt = now.AddMinutes(-16) } }
        };

        return new
        {
            Folders = new[] { new { Id = "f1", Name = "Geology", ParentId = (string?)null, Order = 0 } },
            Decks = new object[] { d1, d2 },
            SessionHistory = new[] { reviewSession, cramSession }
        };
    }
}
