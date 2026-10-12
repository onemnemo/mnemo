using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Identity;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>Resets and due dates set by hand, and the events that record them apart from the review log.</summary>
public sealed class FlashcardReviewEventTests
{
    private static readonly DateTimeOffset Now = new(2026, 3, 5, 9, 30, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset LastReview = Now.AddDays(-10);
    private const string Deck = "deck-1";

    [Fact]
    public void The_kind_numbers_are_pinned()
    {
        Assert.Equal(1, (int)FlashcardReviewEventKind.Reset);
        Assert.Equal(2, (int)FlashcardReviewEventKind.SetDue);
        Assert.Equal(
            [FlashcardReviewEventKind.Reset, FlashcardReviewEventKind.SetDue],
            Enum.GetValues<FlashcardReviewEventKind>());
    }

    [Fact]
    public async Task A_reset_writes_one_event_per_changed_card_with_both_sides_of_the_schedule()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync(Deck);
        await AddReviewAsync(h, "r1", due: Now.AddDays(20));
        await AddReviewAsync(h, "r2", due: Now.AddDays(5));
        await h.AddCardAsync(FlashcardStoreHarness.Card("n1", Deck, "Q", "A"), FlashcardSchedule.NewFor("n1", Now));
        var before = await ScheduleAsync(h, "r1");

        await Service(h).ResetAsync(["r1", "r2", "n1", "missing"], keepCounts: false);

        var events = await EventsAsync(h);
        Assert.Equal(["r1", "r2"], events.Select(e => e.CardId).Order().ToArray());
        var e1 = events.Single(e => e.CardId == "r1");
        Assert.Equal(FlashcardReviewEventKind.Reset, e1.Kind);
        Assert.Equal(Now, e1.At);
        Assert.Equal(Deck, e1.DeckId);
        Assert.Equal(FlashcardScheduleImage.Of(before), e1.Before);
        Assert.Equal(FlashcardScheduleImage.Of(await ScheduleAsync(h, "r1")), e1.After);
        Assert.Equal(FlashcardFsrsState.New, e1.After.State);
        Assert.Null(e1.After.LastReviewedAt);
        Assert.Null(e1.ParamsId);
        Assert.Equal(ReviewEventUid.For("r1", Now, FlashcardReviewEventKind.Reset), e1.Uid);
        Assert.Equal(1, events.Select(e => e.SessionId).Distinct().Count());
        Assert.StartsWith(FlashcardReviewEvent.SessionPrefix, e1.SessionId, StringComparison.Ordinal);
    }

    [Fact]
    public async Task A_reset_that_keeps_counts_records_the_counts_it_kept()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync(Deck);
        await AddReviewAsync(h, "r1", due: Now.AddDays(20));

        await Service(h).ResetAsync(["r1"], keepCounts: true);

        var e = Assert.Single(await EventsAsync(h));
        Assert.Equal(5, e.After.Reps);
        Assert.Equal(1, e.After.Lapses);
        Assert.Equal(LastReview, e.After.LastReviewedAt);
    }

    [Fact]
    public async Task A_due_date_writes_one_event_with_the_settings_it_was_computed_under()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync(Deck);
        await AddReviewAsync(h, "r1", due: Now.AddDays(20));
        await h.AddCardAsync(FlashcardStoreHarness.Card("n1", Deck, "Q", "A"), FlashcardSchedule.NewFor("n1", Now));
        var settings = FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now));

        await Service(h).SetDueAsync(["r1", "n1", "missing"], 3, matchInterval: true);

        var events = await EventsAsync(h);
        Assert.Equal(2, events.Count);
        Assert.All(events, e =>
        {
            Assert.Equal(FlashcardReviewEventKind.SetDue, e.Kind);
            Assert.Equal(settings.Id, e.ParamsId);
            Assert.Equal(0, e.TzOffsetMinutes);
            Assert.False(string.IsNullOrEmpty(e.TzId));
        });
        var r1 = events.Single(e => e.CardId == "r1");
        Assert.Equal(FlashcardScheduleImage.Of(await ScheduleAsync(h, "r1")), r1.After);
        Assert.Equal(Now.AddDays(20), r1.Before.DueDate);
        var n1 = events.Single(e => e.CardId == "n1");
        Assert.Equal(FlashcardFsrsState.New, n1.Before.State);
        Assert.Equal(FlashcardFsrsState.Review, n1.After.State);
        Assert.Equal(new Dictionary<string, string> { [settings.Id] = settings.Json }, await FlashcardSchedulingSettingsTests.StoredSettingsAsync(h));
    }

    [Fact]
    public async Task A_due_date_that_changes_nothing_writes_no_event()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync(Deck);
        await AddReviewAsync(h, "r1", due: new DateTimeOffset(2026, 3, 8, 4, 0, 0, TimeSpan.Zero));

        await Service(h).SetDueAsync(["r1"], 3, matchInterval: false);

        Assert.Empty(await EventsAsync(h));
        Assert.Empty(await FlashcardSchedulingSettingsTests.StoredSettingsAsync(h));
    }

    [Fact]
    public async Task Suspended_cards_and_repositioning_write_no_event()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync(Deck);
        await h.AddCardAsync(
            FlashcardStoreHarness.Card("s1", Deck, "Q", "A", FlashcardCardState.Suspended),
            new FlashcardSchedule("s1", Now, 3d, 5d, 2, 0, FlashcardFsrsState.Review, 0, LastReview));
        await h.AddCardAsync(FlashcardStoreHarness.Card("n1", Deck, "Q", "A"), FlashcardSchedule.NewFor("n1", Now.AddMinutes(-2)));
        await h.AddCardAsync(FlashcardStoreHarness.Card("n2", Deck, "Q", "A"), FlashcardSchedule.NewFor("n2", Now.AddMinutes(-1)));

        await Service(h).SetDueAsync(["s1"], 4, matchInterval: false);
        await Service(h).ResetAsync(["s1"], keepCounts: false);
        await Service(h).RepositionAsync(["n2"], FlashcardQueuePlacement.Start, 1);

        Assert.Empty(await EventsAsync(h));
    }

    [Fact]
    public async Task Events_stay_out_of_the_review_log_and_everything_computed_from_it()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync(Deck);
        await AddReviewAsync(h, "r1", due: Now.AddDays(20));
        await h.Store.WriteAsync((conn, tx, ct) => h.Reviews.AppendAsync(conn, tx, new FlashcardReviewLog(
            FlashcardReviewLog.Unassigned, "r1", Deck, "s", FlashcardReviewGrade.Good, Now.AddDays(-1), 9, 20, 30, 6,
            FlashcardFsrsState.Review, FlashcardFsrsState.Review), ct));
        var answers = await ReviewsAsync(h);
        var retention = await h.Store.ReadAsync((conn, ct) => h.Reviews.GetRetentionSampleAsync(conn, Deck, Now.AddDays(-30), ct));
        var training = await h.Store.ReadAsync((conn, ct) => h.Reviews.ListForPresetAsync(conn, FlashcardPreset.StandardPresetId, ct));
        var exported = await h.Store.ReadAsync((conn, ct) => h.Reviews.ListForCardsAsync(conn, ["r1"], ct));

        await Service(h).SetDueAsync(["r1"], 1, matchInterval: false);
        await Service(h).ResetAsync(["r1"], keepCounts: false);

        Assert.Equal(2, (await EventsAsync(h)).Count);
        Assert.Equal(answers, await ReviewsAsync(h));
        Assert.Equal(retention, await h.Store.ReadAsync((conn, ct) => h.Reviews.GetRetentionSampleAsync(conn, Deck, Now.AddDays(-30), ct)));
        Assert.Equal(training, await h.Store.ReadAsync((conn, ct) => h.Reviews.ListForPresetAsync(conn, FlashcardPreset.StandardPresetId, ct)));
        Assert.Equal(exported, await h.Store.ReadAsync((conn, ct) => h.Reviews.ListForCardsAsync(conn, ["r1"], ct)));
        Assert.Equal(0, (await h.Store.ReadAsync((conn, ct) => h.DailyStats.ListAllForDeckAsync(conn, Deck, ct))).Sum(s => s.ReviewsDone));
    }

    [Fact]
    public async Task The_same_card_changed_twice_in_one_instant_gets_two_different_ids()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync(Deck);
        await AddReviewAsync(h, "r1", due: Now.AddDays(20));

        await Service(h).SetDueAsync(["r1"], 1, matchInterval: false);
        await Service(h).SetDueAsync(["r1"], 2, matchInterval: false);

        var uids = (await EventsAsync(h)).Select(e => e.Uid).ToArray();
        Assert.Equal(2, uids.Distinct(StringComparer.Ordinal).Count());
        Assert.Contains(ReviewEventUid.For("r1", Now, FlashcardReviewEventKind.SetDue), uids);
        Assert.Contains(ReviewEventUid.For("r1", Now.AddTicks(1), FlashcardReviewEventKind.SetDue), uids);
    }

    [Fact]
    public async Task A_failing_event_write_rolls_the_schedule_change_back()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync(Deck);
        await AddReviewAsync(h, "r1", due: Now.AddDays(20));
        var before = await ScheduleAsync(h, "r1");
        await FailEventWritesAsync(h);

        await Assert.ThrowsAnyAsync<Exception>(() => Service(h).ResetAsync(["r1"], keepCounts: false));
        await Assert.ThrowsAnyAsync<Exception>(() => Service(h).SetDueAsync(["r1"], 2, matchInterval: true));

        Assert.Equal(before, await ScheduleAsync(h, "r1"));
        Assert.Empty(await EventsAsync(h));
        Assert.Empty(await FlashcardSchedulingSettingsTests.StoredSettingsAsync(h));
    }

    [Fact]
    public async Task A_card_with_no_recorded_settings_or_review_ids_still_resets_and_logs()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync(Deck);
        await AddReviewAsync(h, "r1", due: Now.AddDays(20));
        Assert.Null((await ScheduleAsync(h, "r1")).LastReviewUid);

        await Service(h).ResetAsync(["r1"], keepCounts: true);

        Assert.Single(await EventsAsync(h));
        Assert.Null((await ScheduleAsync(h, "r1")).LastReviewUid);
    }

    [Fact]
    public async Task Undoing_a_review_keeps_a_settings_row_an_event_still_names()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync(Deck);
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));
        await Service(h).SetDueAsync(["c1"], 0, matchInterval: false);
        var session = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Good);
        var settings = Assert.Single(await FlashcardSchedulingSettingsTests.StoredSettingsAsync(h));

        Assert.True(await session.UndoAsync());

        Assert.Empty(await ReviewsAsync(h));
        Assert.Equal(settings.Key, Assert.Single(await FlashcardSchedulingSettingsTests.StoredSettingsAsync(h)).Key);
        Assert.Equal(settings.Key, Assert.Single(await EventsAsync(h)).ParamsId);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Undo_after_a_reset_or_due_date_is_refused_and_writes_nothing(bool reset)
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync(Deck);
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));
        var session = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Good);
        h.Time.Advance(TimeSpan.FromMinutes(1));
        if (reset)
            await Service(h).ResetAsync(["c1"], keepCounts: false);
        else
            await Service(h).SetDueAsync(["c1"], 5, matchInterval: false);
        var schedule = await ScheduleAsync(h, "c1");
        var reviews = await ReviewsAsync(h);

        Assert.False(await session.UndoAsync());

        Assert.Equal(schedule, await ScheduleAsync(h, "c1"));
        Assert.Equal(reviews, await ReviewsAsync(h));
        Assert.Single(await EventsAsync(h));
    }

    [Fact]
    public async Task Replacing_a_decks_history_removes_its_events_and_settings_nothing_else_names()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync(Deck);
        await AddReviewAsync(h, "r1", due: Now.AddDays(20));
        await Service(h).SetDueAsync(["r1"], 2, matchInterval: false);
        Assert.Single(await EventsAsync(h));
        Assert.Single(await FlashcardSchedulingSettingsTests.StoredSettingsAsync(h));

        await h.Store.WriteAsync((conn, tx, ct) => h.Reviews.DeleteForDeckAsync(conn, tx, Deck, ct));

        Assert.Empty(await EventsAsync(h));
        Assert.Empty(await FlashcardSchedulingSettingsTests.StoredSettingsAsync(h));
    }

    [Fact]
    public async Task A_new_database_has_an_empty_events_table()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.Store.InitializeAsync();

        Assert.True(await FlashcardStoreUpgradeTests.TableExistsAsync(h.Store, "FlashcardReviewEvents"));
        Assert.Empty(await EventsAsync(h));
    }

    internal static Task<IReadOnlyList<FlashcardReviewEvent>> EventsAsync(FlashcardStoreHarness h, string deckId = Deck) =>
        h.Store.ReadAsync((conn, ct) => h.Reviews.ListEventsForDeckAsync(conn, deckId, ct));

    private static Task<IReadOnlyList<FlashcardReviewLog>> ReviewsAsync(FlashcardStoreHarness h) =>
        h.Store.ReadAsync((conn, ct) => h.Reviews.ListAllForDeckAsync(conn, Deck, ct));

    private static Task FailEventWritesAsync(FlashcardStoreHarness h) =>
        h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "CREATE TRIGGER FailEvents BEFORE INSERT ON FlashcardReviewEvents BEGIN SELECT RAISE(ABORT, 'refused'); END;";
            await cmd.ExecuteNonQueryAsync(ct);
        });

    private static FlashcardRescheduleService Service(FlashcardStoreHarness h) =>
        new(h.Store, h.Cards, h.Schedules, h.Decks, h.Presets, h.Reviews, new FsrsScheduler(h.Clock), h.Clock);

    private static FlashcardStudyService Study(FlashcardStoreHarness h) =>
        new(h.Store, h.Decks, h.Schedules, h.Presets, h.Reviews, h.DailyStats, h.Cards, h.Facts, new FsrsScheduler(h.Clock), h.Clock);

    private static Task AddReviewAsync(FlashcardStoreHarness h, string id, DateTimeOffset due) =>
        h.AddCardAsync(
            FlashcardStoreHarness.Card(id, Deck, "Q", "A"),
            new FlashcardSchedule(id, due, 30d, 6d, 5, 1, FlashcardFsrsState.Review, 0, LastReview));

    private static Task<FlashcardSchedule> ScheduleAsync(FlashcardStoreHarness h, string id) =>
        h.Store.ReadAsync(async (conn, ct) => (await h.Schedules.GetAsync(conn, id, ct))!);
}
