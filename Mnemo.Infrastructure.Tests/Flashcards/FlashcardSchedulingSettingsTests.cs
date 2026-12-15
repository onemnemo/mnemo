using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>The scheduling settings and zone each review is stored with.</summary>
public sealed class FlashcardSchedulingSettingsTests
{
    private static readonly DateTimeOffset Now = new(2026, 3, 5, 9, 30, 0, TimeSpan.Zero);
    private static readonly TimeZoneInfo Oslo = TimeZoneInfo.FindSystemTimeZoneById("Europe/Oslo");

    [Fact]
    public void The_standard_preset_always_hashes_to_the_same_id_and_text()
    {
        var settings = FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now));

        Assert.Equal(
            "{\"version\":1,\"scheduler\":1,\"algorithm\":\"fsrs-6\",\"retention\":900000,"
            + "\"weights\":[212000,1293100,2306500,8295600,6413300,833400,3019400,1000,1872200,166600,796000,"
            + "1483500,61400,262900,1648300,601400,1872900,542500,91200,65800,154200],"
            + "\"learningSteps\":[1,10],\"relearnSteps\":[10],\"dayStartHour\":4}",
            settings.Json);
        Assert.Equal(FlashcardSchedulingParams.IdOf(settings.Json), settings.Id);
        Assert.Equal(32, settings.Id.Length);
    }

    [Fact]
    public void The_id_does_not_depend_on_the_culture_of_the_machine()
    {
        var before = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = new CultureInfo("de-DE");
            var german = FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now) with { DesiredRetention = 0.85 });
            CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
            var invariant = FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now) with { DesiredRetention = 0.85 });

            Assert.Equal(invariant, german);
        }
        finally
        {
            CultureInfo.CurrentCulture = before;
        }
    }

    [Fact]
    public void Every_setting_that_changes_a_schedule_changes_the_id()
    {
        var standard = FlashcardPreset.CreateStandard(Now);
        var ids = new[]
        {
            standard,
            standard with { DesiredRetention = 0.8 },
            standard with { LearningSteps = new[] { 1, 10, 30 } },
            standard with { RelearnSteps = new[] { 5 } },
            standard with { NextDayStartsAtHour = 6 },
            standard with { Weights = FlashcardFsrsParameters.Default.Weights.Select((w, i) => i == 0 ? w + 0.01 : w).ToArray() },
        }.Select(p => FlashcardSchedulingParams.For(p).Id).ToList();

        Assert.Equal(ids.Count, ids.Distinct(StringComparer.Ordinal).Count());
    }

    [Fact]
    public void Settings_the_scheduler_ignores_do_not_change_the_id()
    {
        var standard = FlashcardPreset.CreateStandard(Now);
        var same = new[]
        {
            standard with { Name = "Renamed", NewPerDay = 5, MaxReviewsPerDay = 9, ShuffleOrder = true },
            standard with { LearningSteps = new[] { 1, 0, 10, -3 } },
            standard with { DesiredRetention = 0.9, Weights = FlashcardFsrsParameters.Default.Weights },
        };

        // Retention is clamped to its range. 0.5 and 0.7 give the same schedule and must share one row.
        Assert.Equal(
            FlashcardSchedulingParams.For(standard with { DesiredRetention = 0.5 }).Id,
            FlashcardSchedulingParams.For(standard with { DesiredRetention = 0.7 }).Id);
        Assert.Equal(FlashcardSchedulingParams.For(standard).Id, FlashcardSchedulingParams.For(same[0]).Id);
        Assert.Equal(FlashcardSchedulingParams.For(standard).Id, FlashcardSchedulingParams.For(same[1]).Id);
        Assert.Equal(FlashcardSchedulingParams.For(standard).Id, FlashcardSchedulingParams.For(same[2]).Id);
    }

    [Fact]
    public void The_scheduler_constants_match_the_version_the_hash_carries()
    {
        // When one of these changes, a grade gives another result and the scheduler version must change too.
        Assert.Equal(1, FsrsScheduler.SchedulerVersion);
        Assert.Equal(0.70d, FsrsScheduler.MinRetention);
        Assert.Equal(0.99d, FsrsScheduler.MaxRetention);
        Assert.Equal(0.001d, FsrsScheduler.MinStability);
        Assert.Equal(36500d, FsrsScheduler.MaxStability);
        Assert.Equal(36500d, FsrsScheduler.MaxInterval);
    }

    [Fact]
    public void A_zone_id_is_stored_in_iana_form_and_the_offset_follows_daylight_saving()
    {
        Assert.Equal("Europe/Oslo", FlashcardSchedulingParams.ZoneId(Oslo));
        Assert.Equal(60, FlashcardSchedulingParams.OffsetMinutes(Oslo, new DateTimeOffset(2026, 1, 10, 12, 0, 0, TimeSpan.Zero)));
        Assert.Equal(120, FlashcardSchedulingParams.OffsetMinutes(Oslo, new DateTimeOffset(2026, 7, 10, 12, 0, 0, TimeSpan.Zero)));
    }

    [Fact]
    public async Task Grading_a_card_stores_the_settings_it_ran_under_and_the_zone_it_was_cut_in()
    {
        await using var h = new FlashcardStoreHarness(Now, Oslo);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));

        var session = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Good);

        var expected = FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now));
        var review = Assert.Single(await ReviewsAsync(h, deckId));
        Assert.Equal(expected.Id, review.ParamsId);
        Assert.Equal("Europe/Oslo", review.TzId);
        Assert.Equal(60, review.TzOffsetMinutes);
        Assert.Equal(new Dictionary<string, string> { [expected.Id] = expected.Json }, await StoredSettingsAsync(h));
    }

    [Fact]
    public async Task Reviews_under_the_same_settings_share_one_row_and_a_changed_preset_adds_another()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));
        await h.AddCardAsync(FlashcardStoreHarness.Card("c2", deckId, "Q2", "A2"), FlashcardSchedule.NewFor("c2", Now));
        var first = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await first.GradeAsync(FlashcardReviewGrade.Good);
        await first.GradeAsync(FlashcardReviewGrade.Easy);
        Assert.Single(await StoredSettingsAsync(h));

        await h.AddCardAsync(FlashcardStoreHarness.Card("c3", deckId, "Q3", "A3"), FlashcardSchedule.NewFor("c3", Now));
        await h.Store.WriteAsync((conn, tx, ct) => h.Presets.UpsertAsync(
            conn, tx, FlashcardPreset.CreateStandard(Now) with { DesiredRetention = 0.8 }, ct));
        var second = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await second.GradeAsync(FlashcardReviewGrade.Good);

        var reviews = await ReviewsAsync(h, deckId);
        Assert.Equal(3, reviews.Count);
        Assert.Equal(2, reviews.Select(r => r.ParamsId).Distinct(StringComparer.Ordinal).Count());
        Assert.Equal(2, (await StoredSettingsAsync(h)).Count);
    }

    [Fact]
    public async Task Undoing_the_only_review_that_used_a_settings_row_removes_it()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));
        var session = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Good);
        Assert.Single(await StoredSettingsAsync(h));

        Assert.True(await session.UndoAsync());

        Assert.Empty(await ReviewsAsync(h, deckId));
        Assert.Empty(await StoredSettingsAsync(h));
    }

    [Fact]
    public async Task Undoing_one_of_two_reviews_keeps_the_settings_row_the_other_still_names()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));
        var session = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Again);
        h.Time.Advance(TimeSpan.FromMinutes(1));
        await session.GradeAsync(FlashcardReviewGrade.Good);

        Assert.True(await session.UndoAsync());

        var left = Assert.Single(await ReviewsAsync(h, deckId));
        Assert.Contains(left.ParamsId!, (await StoredSettingsAsync(h)).Keys);

        // Grading again after the undo writes the row back and the review points at it.
        await session.GradeAsync(FlashcardReviewGrade.Good);
        var stored = await StoredSettingsAsync(h);
        Assert.All(await ReviewsAsync(h, deckId), r => Assert.Contains(r.ParamsId!, stored.Keys));
    }

    [Fact]
    public async Task A_cram_session_writes_no_review_and_no_settings()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));
        var session = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Cram));

        await session.GradeAsync(FlashcardReviewGrade.Good);

        Assert.Empty(await ReviewsAsync(h, deckId));
        Assert.Empty(await StoredSettingsAsync(h));
    }

    [Fact]
    public async Task A_review_appended_without_settings_reads_back_with_none()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();

        await h.Store.WriteAsync((conn, tx, ct) => h.Reviews.AppendAsync(conn, tx, new FlashcardReviewLog(
            FlashcardReviewLog.Unassigned, "c1", deckId, "s", FlashcardReviewGrade.Good, Now, 0, 1, null, null,
            FlashcardFsrsState.New, FlashcardFsrsState.Review), ct));

        var review = Assert.Single(await ReviewsAsync(h, deckId));
        Assert.Null(review.ParamsId);
        Assert.Null(review.TzId);
        Assert.Null(review.TzOffsetMinutes);
    }

    [Fact]
    public async Task A_row_written_by_a_build_that_does_not_know_the_columns_still_reads()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.Store.InitializeAsync();

        await h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = """
                INSERT INTO FlashcardReviews
                    (CardId, DeckId, SessionId, Grade, ReviewedAt, ElapsedDays, ScheduledDays, StabilityAfter, DifficultyAfter, StateBefore, StateAfter, Origin, Uid)
                VALUES ('c1', $deck, 's', 3, '2026-03-05T09:30:00.0000000+00:00', 0, 1, NULL, NULL, 0, 2, 0, 'old-build-row');
                """;
            cmd.Parameters.AddWithValue("$deck", deckId);
            await cmd.ExecuteNonQueryAsync(ct);
        });

        var review = Assert.Single(await ReviewsAsync(h, deckId));
        Assert.Equal("old-build-row", review.Uid);
        Assert.Null(review.ParamsId);
    }

    [Fact]
    public async Task Deleting_a_decks_reviews_removes_settings_nothing_uses_but_keeps_shared_ones()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        var otherDeck = await h.SeedDeckAsync("deck-2");
        var a = FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now));
        var b = FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now) with { DesiredRetention = 0.8 });
        await h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            var minute = 0;
            foreach (var (deck, settings) in new[] { (deckId, a), (otherDeck, a), (deckId, b) })
            {
                minute++;
                await h.Reviews.EnsureSettingsAsync(conn, tx, settings, ct);
                await h.Reviews.AppendAsync(conn, tx, new FlashcardReviewLog(
                    FlashcardReviewLog.Unassigned, "c-" + deck, deck, "s", FlashcardReviewGrade.Good, Now.AddMinutes(minute), 0, 1, null, null,
                    FlashcardFsrsState.New, FlashcardFsrsState.Review, ParamsId: settings.Id), ct);
            }
        });

        await h.Store.WriteAsync((conn, tx, ct) => h.Reviews.DeleteForDeckAsync(conn, tx, deckId, ct));

        Assert.Equal(new[] { a.Id }, (await StoredSettingsAsync(h)).Keys.ToArray());
    }

    [Fact]
    public async Task Grading_a_card_stores_the_step_and_due_date_it_ended_on()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));
        var session = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));

        await session.GradeAsync(FlashcardReviewGrade.Good);
        h.Time.Advance(TimeSpan.FromMinutes(1));
        await session.GradeAsync(FlashcardReviewGrade.Good);

        var schedule = (await h.Store.ReadAsync((conn, ct) => h.Schedules.GetAsync(conn, "c1", ct)))!;
        var reviews = await ReviewsAsync(h, deckId);
        Assert.Equal(new int?[] { 0, 1 }, reviews.Select(r => r.StepIndexAfter).ToArray());
        Assert.Equal(schedule.DueDate, reviews[1].DueAfter);
    }

    [Fact]
    public async Task Undoing_a_review_leaves_settings_it_did_not_use_alone()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));
        var stray = FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now) with { DesiredRetention = 0.75 });
        await h.Store.WriteAsync((conn, tx, ct) => h.Reviews.EnsureSettingsAsync(conn, tx, stray, ct));
        var session = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Good);

        Assert.True(await session.UndoAsync());

        Assert.Equal(new[] { stray.Id }, (await StoredSettingsAsync(h)).Keys.ToArray());
    }

    [Fact]
    public async Task Deleting_a_decks_reviews_leaves_settings_that_were_never_theirs()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        var used = FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now));
        var stray = FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now) with { DesiredRetention = 0.75 });
        await h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await h.Reviews.EnsureSettingsAsync(conn, tx, used, ct);
            await h.Reviews.EnsureSettingsAsync(conn, tx, stray, ct);
            await h.Reviews.AppendAsync(conn, tx, new FlashcardReviewLog(
                FlashcardReviewLog.Unassigned, "c1", deckId, "s", FlashcardReviewGrade.Good, Now, 0, 1, null, null,
                FlashcardFsrsState.New, FlashcardFsrsState.Review, ParamsId: used.Id), ct);
        });

        await h.Store.WriteAsync((conn, tx, ct) => h.Reviews.DeleteForDeckAsync(conn, tx, deckId, ct));

        Assert.Equal(new[] { stray.Id }, (await StoredSettingsAsync(h)).Keys.ToArray());
    }

    [Fact]
    public void The_settings_this_build_writes_are_valid()
    {
        var settings = FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now));

        Assert.True(FlashcardSchedulingParams.IsValid(settings.Id, settings.Json));
    }

    [Theory]
    [InlineData("\"version\":1", "\"version\":2")]
    [InlineData("\"fsrs-6\"", "\"fsrs-7\"")]
    [InlineData("\"retention\":900000", "\"retention\":500000")]
    [InlineData("\"retention\":900000", "\"retention\":990001")]
    [InlineData("\"weights\":[212000,", "\"weights\":[")]
    [InlineData("\"weights\":[212000,", "\"weights\":[212000,212000,")]
    [InlineData("\"weights\":[212000,", "\"weights\":[999999999,")]
    [InlineData("\"learningSteps\":[1,10]", "\"learningSteps\":[0,10]")]
    [InlineData("\"relearnSteps\":[10]", "\"relearnSteps\":[9999999]")]
    [InlineData("\"dayStartHour\":4", "\"dayStartHour\":24")]
    public void Settings_that_hash_correctly_but_are_out_of_range_are_not_valid(string find, string replace)
    {
        var json = FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now)).Json;
        Assert.Contains(find, json);
        var mutated = json.Replace(find, replace, StringComparison.Ordinal);

        Assert.False(FlashcardSchedulingParams.IsValid(FlashcardSchedulingParams.IdOf(mutated), mutated));
    }

    [Fact]
    public void Settings_that_are_malformed_oversized_or_misnamed_are_not_valid()
    {
        var settings = FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now));
        var oversized = settings.Json[..^1] + ",\"pad\":\"" + new string('x', 3000) + "\"}";

        Assert.False(FlashcardSchedulingParams.IsValid(FlashcardSchedulingParams.IdOf("[1"), "[1"));
        Assert.False(FlashcardSchedulingParams.IsValid(FlashcardSchedulingParams.IdOf("[]"), "[]"));
        Assert.False(FlashcardSchedulingParams.IsValid(FlashcardSchedulingParams.IdOf(oversized), oversized));
        Assert.False(FlashcardSchedulingParams.IsValid("0000", settings.Json));
        Assert.False(FlashcardSchedulingParams.IsValid(settings.Id, null));
    }

    [Theory]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    public void A_preset_with_a_setting_that_cannot_be_written_exactly_is_refused(double retention)
    {
        var weights = FlashcardFsrsParameters.Default.Weights.ToArray();
        weights[0] = retention;

        Assert.Throws<ArgumentOutOfRangeException>(() =>
            FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now) with { Weights = weights }));
        if (double.IsNaN(retention))
        {
            Assert.Throws<ArgumentOutOfRangeException>(() =>
                FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now) with { DesiredRetention = retention }));
        }
    }

    [Fact]
    public void A_weight_too_large_to_scale_is_refused()
    {
        var weights = FlashcardFsrsParameters.Default.Weights.ToArray();
        weights[0] = 1e300;

        Assert.Throws<ArgumentOutOfRangeException>(() =>
            FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now) with { Weights = weights }));
    }

    [Fact]
    public async Task A_preset_the_settings_cannot_describe_can_still_be_graded_with_no_settings_recorded()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));
        var weights = FlashcardFsrsParameters.Default.Weights.ToArray();
        weights[0] = 1e300;
        await h.Store.WriteAsync((conn, tx, ct) => h.Presets.UpsertAsync(
            conn, tx, FlashcardPreset.CreateStandard(Now) with { Weights = weights }, ct));
        var logger = new TestLogger();
        var study = new FlashcardStudyService(h.Store, h.Decks, h.Schedules, h.Presets, h.Reviews, h.DailyStats, h.Cards, h.Facts, new FsrsScheduler(h.Clock), h.Clock, logger: logger);
        var session = await study.StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));

        await session.GradeAsync(FlashcardReviewGrade.Good);

        var review = Assert.Single(await ReviewsAsync(h, deckId));
        Assert.Null(review.ParamsId);
        Assert.Empty(await StoredSettingsAsync(h));
        Assert.Contains(logger.Entries, e => e.Level == Mnemo.Core.Enums.LogLevel.Warning);
    }

    private static FlashcardStudyService Study(FlashcardStoreHarness h) =>
        new(h.Store, h.Decks, h.Schedules, h.Presets, h.Reviews, h.DailyStats, h.Cards, h.Facts, new FsrsScheduler(h.Clock), h.Clock);

    private static Task<IReadOnlyList<FlashcardReviewLog>> ReviewsAsync(FlashcardStoreHarness h, string deckId) =>
        h.Store.ReadAsync((conn, ct) => h.Reviews.ListAllForDeckAsync(conn, deckId, ct));

    internal static Task<Dictionary<string, string>> StoredSettingsAsync(FlashcardStoreHarness h) =>
        h.Store.ReadAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT Id, Json FROM FlashcardSchedulingParams";
            var found = new Dictionary<string, string>(StringComparer.Ordinal);
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                found[reader.GetString(0)] = reader.GetString(1);
            return found;
        });
}
