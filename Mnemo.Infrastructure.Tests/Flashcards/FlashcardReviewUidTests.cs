using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Identity;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Services.ImportExport.Adapters.Anki;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>Where a review gets its id, and what a schedule remembers about the review that moved it.</summary>
public sealed class FlashcardReviewUidTests
{
    private static readonly DateTimeOffset Now = new(2026, 3, 5, 9, 30, 0, TimeSpan.Zero);

    [Fact]
    public async Task Grading_a_card_gives_its_review_the_derived_id_and_points_the_schedule_at_it()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));

        var session = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Good);

        var review = Assert.Single(await ReviewsAsync(h, deckId));
        Assert.Equal(ReviewUid.For("c1", Now, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied), review.Uid);
        Assert.Equal(review.Uid, (await ScheduleAsync(h, "c1")).LastReviewUid);
    }

    [Fact]
    public async Task Undo_points_the_schedule_back_at_the_review_before_it_or_at_none()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));
        var session = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));

        await session.GradeAsync(FlashcardReviewGrade.Again);
        var first = (await ScheduleAsync(h, "c1")).LastReviewUid;
        Assert.NotNull(first);

        h.Time.Advance(TimeSpan.FromMinutes(1));
        await session.GradeAsync(FlashcardReviewGrade.Good);
        Assert.NotEqual(first, (await ScheduleAsync(h, "c1")).LastReviewUid);

        Assert.True(await session.UndoAsync());
        Assert.Equal(first, (await ScheduleAsync(h, "c1")).LastReviewUid);

        Assert.True(await session.UndoAsync());
        Assert.Null((await ScheduleAsync(h, "c1")).LastReviewUid);
        Assert.Empty(await ReviewsAsync(h, deckId));
    }

    [Fact]
    public async Task A_schedule_write_that_is_not_a_review_keeps_the_review_it_already_names()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));
        var session = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Good);
        var named = (await ScheduleAsync(h, "c1")).LastReviewUid;

        await h.Store.WriteAsync((conn, tx, ct) => h.Schedules.UpsertAsync(
            conn, tx, FlashcardSchedule.NewFor("c1", Now.AddDays(5)) with { LastReviewedAt = Now }, ct));

        var after = await ScheduleAsync(h, "c1");
        Assert.Equal(Now.AddDays(5), after.DueDate);
        Assert.Equal(named, after.LastReviewUid);
    }

    [Fact]
    public async Task Resetting_a_card_to_new_clears_the_review_its_schedule_named()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("c1", deckId, "Q", "A"), FlashcardSchedule.NewFor("c1", Now));
        var session = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Good);
        Assert.NotNull((await ScheduleAsync(h, "c1")).LastReviewUid);

        await h.Store.WriteAsync((conn, tx, ct) => h.Schedules.UpsertAsync(
            conn, tx, FlashcardSchedule.NewFor("c1", Now.AddDays(5)), ct));

        var after = await ScheduleAsync(h, "c1");
        Assert.Null(after.LastReviewedAt);
        Assert.Null(after.LastReviewUid);
    }

    [Fact]
    public async Task Restoring_identical_answers_without_ids_keeps_each_of_them()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        var log = Log("c1", deckId, Now, FlashcardReviewGrade.Good);
        await h.Store.WriteAsync((conn, tx, ct) => h.Reviews.AppendAsync(conn, tx, log, ct));

        await h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await h.Reviews.RestoreAsync(conn, tx, log, ct);
            await h.Reviews.RestoreAsync(conn, tx, log, ct);
        });

        var rows = await ReviewsAsync(h, deckId);
        Assert.Equal(3, rows.Count);
        Assert.Equal(3, rows.Select(r => r.Uid).Distinct(StringComparer.Ordinal).Count());
    }

    [Fact]
    public async Task Appending_stamps_the_derived_id_and_gives_an_identical_answer_an_id_of_its_own()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        var log = Log("c1", deckId, Now, FlashcardReviewGrade.Good);

        await h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await h.Reviews.AppendAsync(conn, tx, log, ct);
            await h.Reviews.AppendAsync(conn, tx, log, ct);
            await h.Reviews.AppendAsync(conn, tx, log with { Uid = "019cbd55263b7dcf82d72005d4a6afc8" }, ct);
        });

        var rows = await ReviewsAsync(h, deckId);
        Assert.Equal(ReviewUid.For("c1", Now, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied), rows[0].Uid);
        Assert.Equal(ReviewUid.For("c1", Now.AddTicks(1), FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied), rows[1].Uid);
        Assert.Equal("019cbd55263b7dcf82d72005d4a6afc8", rows[2].Uid);
    }

    [Fact]
    public async Task Restoring_a_review_whose_id_is_already_stored_skips_it()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        var uid = ReviewUid.For("c1", Now, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied);
        long stored = 0;
        await h.Store.WriteAsync(async (conn, tx, ct) =>
            stored = await h.Reviews.AppendAsync(conn, tx, Log("c1", deckId, Now, FlashcardReviewGrade.Good), ct));

        long again = 0;
        long otherId = 0;
        await h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            again = await h.Reviews.RestoreAsync(conn, tx, Log("c1", deckId, Now, FlashcardReviewGrade.Good) with { Id = 99, Uid = uid }, ct);
            // A different local id for the same review is still the same review.
            otherId = await h.Reviews.RestoreAsync(conn, tx, Log("c1", deckId, Now, FlashcardReviewGrade.Good) with { Id = 7, Uid = uid }, ct);
        });

        Assert.Equal(stored, again);
        Assert.Equal(stored, otherId);
        Assert.Single(await ReviewsAsync(h, deckId));
    }

    [Fact]
    public async Task Restoring_a_review_under_a_taken_local_id_still_appends_when_its_own_id_is_new()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.Store.WriteAsync((conn, tx, ct) => h.Reviews.AppendAsync(conn, tx, Log("c1", deckId, Now, FlashcardReviewGrade.Good), ct));

        await h.Store.WriteAsync((conn, tx, ct) => h.Reviews.RestoreAsync(
            conn, tx, Log("c2", deckId, Now, FlashcardReviewGrade.Good) with { Id = 1 }, ct));

        var rows = await ReviewsAsync(h, deckId);
        Assert.Equal(2, rows.Count);
        Assert.Equal(2, rows.Select(r => r.Uid).Distinct(StringComparer.Ordinal).Count());
    }

    [Fact]
    public void The_anki_row_a_review_exports_as_does_not_depend_on_its_id()
    {
        var log = Log("c1", "deck-1", Now, FlashcardReviewGrade.Good) with { ScheduledDays = 4, ElapsedDays = 2 };

        Assert.Equal(AnkiRevlog.FromReviewLog(log, 5), AnkiRevlog.FromReviewLog(log with { Uid = "x" }, 5));
    }

    [Fact]
    public async Task Imported_anki_answers_get_ids_from_the_same_derivation()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        var rows = new[] { new AnkiRevlogRow(Now.ToUnixTimeMilliseconds(), 0, 3, 4, 0, 2500, 0) };
        var logs = AnkiRevlog.ToReviewLogs("c1", deckId, "imported-s", rows);

        await new FlashcardReviewHistoryService(h.Store, h.Reviews).AddImportedAsync(logs);

        var review = Assert.Single(await ReviewsAsync(h, deckId));
        Assert.Equal(FlashcardReviewOrigin.Imported, review.Origin);
        Assert.Equal(ReviewUid.For("c1", Now, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Imported), review.Uid);
    }

    private static FlashcardReviewLog Log(string cardId, string deckId, DateTimeOffset at, FlashcardReviewGrade grade) =>
        new(FlashcardReviewLog.Unassigned, cardId, deckId, "s", grade, at, 0, 1, null, null,
            FlashcardFsrsState.New, FlashcardFsrsState.Review);

    private static FlashcardStudyService Study(FlashcardStoreHarness h) =>
        new(h.Store, h.Decks, h.Schedules, h.Presets, h.Reviews, h.DailyStats, h.Cards, h.Facts, new FsrsScheduler(h.Clock), h.Clock);

    private static Task<IReadOnlyList<FlashcardReviewLog>> ReviewsAsync(FlashcardStoreHarness h, string deckId) =>
        h.Store.ReadAsync((conn, ct) => h.Reviews.ListAllForDeckAsync(conn, deckId, ct));

    private static async Task<FlashcardSchedule> ScheduleAsync(FlashcardStoreHarness h, string cardId) =>
        (await h.Store.ReadAsync((conn, ct) => h.Schedules.GetAsync(conn, cardId, ct)))!;
}
