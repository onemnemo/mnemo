using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Tests.Widgets;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards.Persistence;

public sealed class FlashcardStoreVersionMatrixTests
{
    private static readonly (string Table, string Column)[] ExpectedColumns =
    [
        ("FlashcardDecks", "Icon"),
        ("FlashcardReviews", "StateBefore"),
        ("FlashcardPresets", "NextDayStartsAtHour"),
        ("FlashcardPresets", "LeechThreshold"),
        ("FlashcardPresets", "LeechAction"),
        ("FlashcardCards", "FactId"),
        ("FlashcardCards", "LayoutKey"),
        ("FlashcardScheduling", "BuriedUntil"),
        ("FlashcardDecks", "TrashId"),
        ("FlashcardFacts", "TrashId"),
        ("FlashcardCards", "TrashId"),
        ("FlashcardReviews", "Origin"),
        ("FlashcardCards", "SweptTrashId"),
        ("FlashcardCards", "SweptMaskJson"),
        ("FlashcardReviews", "Uid"),
        ("FlashcardScheduling", "LastReviewUid"),
        ("FlashcardReviews", "ParamsId"),
        ("FlashcardReviews", "TzId"),
        ("FlashcardReviews", "TzOffsetMinutes"),
        ("FlashcardReviews", "StepIndexAfter"),
        ("FlashcardReviews", "DueAfter"),
        ("FlashcardPresets", "ExtraJson"),
        ("FlashcardDecks", "ExtraJson"),
        ("FlashcardCardTypes", "ExtraJson"),
        ("FlashcardFacts", "ExtraJson"),
        ("FlashcardCards", "ExtraJson"),
        ("FlashcardScheduling", "ExtraJson"),
    ];

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    [InlineData(3)]
    [InlineData(4)]
    [InlineData(5)]
    [InlineData(6)]
    [InlineData(7)]
    [InlineData(8)]
    [InlineData(9)]
    [InlineData(10)]
    [InlineData(11)]
    [InlineData(12)]
    [InlineData(13)]
    [InlineData(14)]
    [InlineData(15)]
    [InlineData(16)]
    [InlineData(17)]
    public async Task Opening_a_database_from_any_version_reaches_current_with_every_column_present(int fromVersion)
    {
        var path = Path.Combine(Path.GetTempPath(), $"mnemo_fc_matrix_v{fromVersion}_{Guid.NewGuid():N}.db");
        try
        {
            await WriteAtVersionAsync(path, fromVersion, "deck-1", "card-1");

            var decks = new DeckRepository();
            var cards = new CardRepository();
            await using var store = new FlashcardStore(new TestLogger(), path);
            await store.InitializeAsync();

            Assert.Equal(FlashcardStoreSchema.TargetVersion, await ReadStoredVersionAsync(path));

            foreach (var (table, column) in ExpectedColumns)
                Assert.True(
                    await FlashcardStoreUpgradeTests.ColumnExistsAsync(store, table, column),
                    $"{table}.{column} is missing after opening a v{fromVersion} database.");

            var occlusionType = await store.ReadAsync((conn, ct) => new CardTypeRepository().GetAsync(conn, "occlusion", ct));
            Assert.NotNull(occlusionType);
            Assert.Equal(FlashcardGenerators.Occlusion, occlusionType!.Generator);

            Assert.True(
                await FlashcardStoreUpgradeTests.IndexExistsAsync(store, "UX_Reviews_Uid"),
                $"UX_Reviews_Uid is missing after opening a v{fromVersion} database.");
            Assert.True(
                await FlashcardStoreUpgradeTests.IndexExistsAsync(store, "IX_Reviews_NoUid"),
                $"IX_Reviews_NoUid is missing after opening a v{fromVersion} database.");
            Assert.True(
                await FlashcardStoreUpgradeTests.IndexExistsAsync(store, "IX_Reviews_Params"),
                $"IX_Reviews_Params is missing after opening a v{fromVersion} database.");
            Assert.True(
                await FlashcardStoreUpgradeTests.TableExistsAsync(store, "FlashcardReviewEvents"),
                $"FlashcardReviewEvents is missing after opening a v{fromVersion} database.");
            Assert.True(
                await FlashcardStoreUpgradeTests.IndexExistsAsync(store, "UX_ReviewEvents_Uid"),
                $"UX_ReviewEvents_Uid is missing after opening a v{fromVersion} database.");
            Assert.True(
                await FlashcardStoreUpgradeTests.TableExistsAsync(store, "FlashcardSchedulingParams"),
                $"FlashcardSchedulingParams is missing after opening a v{fromVersion} database.");
            Assert.True(
                await FlashcardStoreUpgradeTests.IndexExistsAsync(store, "IX_Decks_Live"),
                $"IX_Decks_Live is missing after opening a v{fromVersion} database.");

            var deck = await store.ReadAsync((conn, ct) => decks.GetHeaderAsync(conn, "deck-1", ct));
            Assert.NotNull(deck);
            var card = await store.ReadAsync((conn, ct) => cards.GetAsync(conn, "card-1", ct));
            Assert.NotNull(card);
            Assert.Equal("Q", card!.Front);

            if (fromVersion < 6)
            {
                Assert.NotNull(card.FactId);
                var fact = await store.ReadAsync((conn, ct) => new FactRepository().GetAsync(conn, card.FactId!, ct));
                Assert.NotNull(fact);
                Assert.Equal("basic", fact!.TypeId);
            }
        }
        finally
        {
            FlashcardStoreUpgradeTests.Delete(path);
        }
    }

    [Fact]
    public async Task A_review_from_before_scheduling_settings_were_recorded_keeps_them_unknown()
    {
        var path = Path.Combine(Path.GetTempPath(), $"mnemo_fc_matrix_settings_{Guid.NewGuid():N}.db");
        try
        {
            await WriteAtVersionAsync(path, 15, "deck-1", "card-1");
            await ExecuteAsync(path, """
                INSERT INTO FlashcardReviews
                    (CardId, DeckId, SessionId, Grade, ReviewedAt, ElapsedDays, ScheduledDays, StateBefore, StateAfter, Origin, Uid)
                VALUES ('card-1', 'deck-1', 's', 3, '2026-03-05T09:30:00.0000000+00:00', 0, 1, 0, 2, 0, 'u1');
                """);

            await using var store = new FlashcardStore(new TestLogger(), path);
            await store.InitializeAsync();

            var reviews = await store.ReadAsync((conn, ct) => new ReviewRepository().ListAllForDeckAsync(conn, "deck-1", ct));
            var review = Assert.Single(reviews);
            Assert.Null(review.ParamsId);
            Assert.Null(review.TzId);
            Assert.Null(review.TzOffsetMinutes);
            Assert.Null(review.StepIndexAfter);
            Assert.Null(review.DueAfter);
            Assert.Equal(0, await store.ReadAsync(async (conn, ct) =>
            {
                await using var cmd = conn.CreateCommand();
                cmd.CommandText = "SELECT COUNT(*) FROM FlashcardSchedulingParams";
                return Convert.ToInt32(await cmd.ExecuteScalarAsync(ct));
            }));
        }
        finally
        {
            FlashcardStoreUpgradeTests.Delete(path);
        }
    }

    private static async Task WriteAtVersionAsync(string path, int targetVersion, string deckId, string cardId)
    {
        await FlashcardStoreUpgradeTests.WriteRealCollectionAsync(path, deckId, cardId);

        if (targetVersion < 18) await StripExtraJsonAsync(path);
        if (targetVersion < 17) await StripReviewEventsAsync(path);
        if (targetVersion < 16) await StripSchedulingSettingsAsync(path);
        if (targetVersion < 15) await StripReviewUidAsync(path);
        if (targetVersion < 13) await StripOcclusionAsync(path);
        if (targetVersion < 12) await StripSweptTrashIdAsync(path);
        if (targetVersion < 10) await StripLiveIndexesAsync(path);
        if (targetVersion < 9) await StripOriginAsync(path);
        if (targetVersion < 8) await StripTrashAsync(path);
        if (targetVersion < 7) await StripBuriedUntilAsync(path);
        if (targetVersion < 6) await StripFactsAsync(path);
        if (targetVersion < 5) await StripLeechAsync(path);
        if (targetVersion < 4) await StripNextDayStartAsync(path);
        if (targetVersion < 3) await StripStateBeforeAsync(path);
        if (targetVersion < 2) await StripIconAsync(path);

        await FlashcardStoreUpgradeTests.SetVersionAsync(path, targetVersion);
    }

    // --- Strip steps, one per version transition, applied high to low. ---
    // Each removes exactly what the commit introducing that version added to
    // FlashcardStoreSchema (verified against git history), nothing more.

    /// <summary>v18 added ExtraJson to the six tables that hold library rows.</summary>
    internal static Task StripExtraJsonAsync(string path) =>
        ExecuteAsync(
            path,
            """
            ALTER TABLE FlashcardPresets DROP COLUMN ExtraJson;
            ALTER TABLE FlashcardDecks DROP COLUMN ExtraJson;
            ALTER TABLE FlashcardCardTypes DROP COLUMN ExtraJson;
            ALTER TABLE FlashcardFacts DROP COLUMN ExtraJson;
            ALTER TABLE FlashcardCards DROP COLUMN ExtraJson;
            ALTER TABLE FlashcardScheduling DROP COLUMN ExtraJson;
            """);

    /// <summary>v17 added the review events table and its indexes, and nothing else.</summary>
    internal static Task StripReviewEventsAsync(string path) =>
        ExecuteAsync(path, "DROP TABLE IF EXISTS FlashcardReviewEvents;");

    /// <summary>v16 added FlashcardReviews.ParamsId, TzId, TzOffsetMinutes, StepIndexAfter and DueAfter, an index over the first, and the settings table.</summary>
    internal static Task StripSchedulingSettingsAsync(string path) =>
        ExecuteAsync(
            path,
            """
            DROP INDEX IF EXISTS IX_Reviews_Params;
            DROP TABLE IF EXISTS FlashcardSchedulingParams;
            ALTER TABLE FlashcardReviews DROP COLUMN ParamsId;
            ALTER TABLE FlashcardReviews DROP COLUMN TzId;
            ALTER TABLE FlashcardReviews DROP COLUMN TzOffsetMinutes;
            ALTER TABLE FlashcardReviews DROP COLUMN StepIndexAfter;
            ALTER TABLE FlashcardReviews DROP COLUMN DueAfter;
            """);

    /// <summary>
    /// v15 added FlashcardReviews.Uid, FlashcardScheduling.LastReviewUid and the two indexes over
    /// the first. The scheduling table is rebuilt for the reason <see cref="StripBuriedUntilAsync"/>
    /// gives: the stored text of its last columns cannot be rewritten by DROP COLUMN.
    /// </summary>
    internal static Task StripReviewUidAsync(string path) =>
        ExecuteAsync(
            path,
            """
            DROP INDEX IF EXISTS UX_Reviews_Uid;
            DROP INDEX IF EXISTS IX_Reviews_NoUid;
            ALTER TABLE FlashcardReviews DROP COLUMN Uid;
            CREATE TABLE FlashcardScheduling_v13 (
                CardId            TEXT PRIMARY KEY REFERENCES FlashcardCards(Id) ON DELETE CASCADE,
                DueDate           TEXT NOT NULL,
                Stability         REAL NULL,
                Difficulty        REAL NULL,
                Reps              INTEGER NOT NULL DEFAULT 0,
                Lapses            INTEGER NOT NULL DEFAULT 0,
                FsrsState         INTEGER NOT NULL DEFAULT 0,
                LearningStepIndex INTEGER NOT NULL DEFAULT 0,
                LastReviewedAt    TEXT NULL,
                BuriedUntil       TEXT NULL
            );
            INSERT INTO FlashcardScheduling_v13
                SELECT CardId, DueDate, Stability, Difficulty, Reps, Lapses, FsrsState, LearningStepIndex, LastReviewedAt, BuriedUntil
                FROM FlashcardScheduling;
            DROP TABLE FlashcardScheduling;
            ALTER TABLE FlashcardScheduling_v13 RENAME TO FlashcardScheduling;
            """);

    /// <summary>v13 added FlashcardCards.SweptMaskJson and seeded the image occlusion card type.</summary>
    private static Task StripOcclusionAsync(string path) =>
        ExecuteAsync(
            path,
            """
            ALTER TABLE FlashcardCards DROP COLUMN SweptMaskJson;
            DELETE FROM FlashcardCardTypes WHERE Id = 'occlusion';
            """);

    private static Task StripSweptTrashIdAsync(string path) =>
        ExecuteAsync(path, "ALTER TABLE FlashcardCards DROP COLUMN SweptTrashId;");

    private static Task StripLiveIndexesAsync(string path) =>
        ExecuteAsync(
            path,
            """
            DROP INDEX IF EXISTS IX_Decks_Live;
            DROP INDEX IF EXISTS IX_Folders_Live;
            """);

    private static Task StripOriginAsync(string path) =>
        ExecuteAsync(path, "ALTER TABLE FlashcardReviews DROP COLUMN Origin;");

    private static Task StripTrashAsync(string path) =>
        ExecuteAsync(
            path,
            """
            DROP INDEX IF EXISTS IX_Folders_Trash;
            DROP INDEX IF EXISTS IX_Decks_Trash;
            DROP INDEX IF EXISTS IX_Facts_Trash;
            DROP INDEX IF EXISTS IX_Cards_Trash;
            DROP INDEX IF EXISTS IX_Cards_Live_Deck;
            DROP INDEX IF EXISTS IX_Facts_Live_Deck;
            DROP INDEX IF EXISTS IX_Decks_Live;
            DROP INDEX IF EXISTS IX_Folders_Live;
            DROP TABLE IF EXISTS FlashcardTrashFactHomes;
            ALTER TABLE FlashcardDecks   DROP COLUMN TrashId;
            ALTER TABLE FlashcardFacts   DROP COLUMN TrashId;
            ALTER TABLE FlashcardCards   DROP COLUMN TrashId;
            """);

    private static Task StripBuriedUntilAsync(string path) =>
        ExecuteAsync(
            path,
            """
            CREATE TABLE FlashcardScheduling_v6 (
                CardId            TEXT PRIMARY KEY REFERENCES FlashcardCards(Id) ON DELETE CASCADE,
                DueDate           TEXT NOT NULL,
                Stability         REAL NULL,
                Difficulty        REAL NULL,
                Reps              INTEGER NOT NULL DEFAULT 0,
                Lapses            INTEGER NOT NULL DEFAULT 0,
                FsrsState         INTEGER NOT NULL DEFAULT 0,
                LearningStepIndex INTEGER NOT NULL DEFAULT 0,
                LastReviewedAt    TEXT NULL
            );
            INSERT INTO FlashcardScheduling_v6
                SELECT CardId, DueDate, Stability, Difficulty, Reps, Lapses, FsrsState, LearningStepIndex, LastReviewedAt
                FROM FlashcardScheduling;
            DROP TABLE FlashcardScheduling;
            ALTER TABLE FlashcardScheduling_v6 RENAME TO FlashcardScheduling;
            """);

    private static Task StripFactsAsync(string path) =>
        ExecuteAsync(
            path,
            """
            DROP INDEX IF EXISTS UX_Cards_Fact_Layout;
            DROP INDEX IF EXISTS IX_Cards_Fact;
            ALTER TABLE FlashcardCards DROP COLUMN FactId;
            ALTER TABLE FlashcardCards DROP COLUMN LayoutKey;
            DROP TABLE IF EXISTS FlashcardFacts;
            DROP TABLE IF EXISTS FlashcardCardTypes;
            """);

    private static Task StripLeechAsync(string path) =>
        ExecuteAsync(
            path,
            """
            ALTER TABLE FlashcardPresets DROP COLUMN LeechThreshold;
            ALTER TABLE FlashcardPresets DROP COLUMN LeechAction;
            """);

    private static Task StripNextDayStartAsync(string path) =>
        ExecuteAsync(path, "ALTER TABLE FlashcardPresets DROP COLUMN NextDayStartsAtHour;");

    private static Task StripStateBeforeAsync(string path) =>
        ExecuteAsync(
            path,
            """
            CREATE TABLE FlashcardReviews_v2 (
                Id              INTEGER PRIMARY KEY AUTOINCREMENT,
                CardId          TEXT NOT NULL,
                DeckId          TEXT NOT NULL,
                SessionId       TEXT NOT NULL,
                Grade           INTEGER NOT NULL,
                ReviewedAt      TEXT NOT NULL,
                ElapsedDays     REAL NOT NULL,
                ScheduledDays   REAL NOT NULL,
                StabilityAfter  REAL NULL,
                DifficultyAfter REAL NULL,
                StateAfter      INTEGER NOT NULL
            );
            INSERT INTO FlashcardReviews_v2
                SELECT Id, CardId, DeckId, SessionId, Grade, ReviewedAt, ElapsedDays, ScheduledDays,
                       StabilityAfter, DifficultyAfter, StateAfter
                FROM FlashcardReviews;
            DROP TABLE FlashcardReviews;
            ALTER TABLE FlashcardReviews_v2 RENAME TO FlashcardReviews;
            """);

    private static Task StripIconAsync(string path) =>
        ExecuteAsync(path, "ALTER TABLE FlashcardDecks DROP COLUMN Icon;");

    internal static async Task ExecuteAsync(string path, string sql)
    {
        SqliteTestPools.ClearPoolFor(path);
        await using var conn = new SqliteConnection($"Data Source={path}");
        await conn.OpenAsync();
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        await cmd.ExecuteNonQueryAsync();
    }

    private static async Task<int> ReadStoredVersionAsync(string path)
    {
        SqliteTestPools.ClearPoolFor(path);
        await using var conn = new SqliteConnection($"Data Source={path}");
        await conn.OpenAsync();
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = "SELECT MAX(Version) FROM FlashcardSchemaVersion;";
        return Convert.ToInt32(await cmd.ExecuteScalarAsync());
    }
}
