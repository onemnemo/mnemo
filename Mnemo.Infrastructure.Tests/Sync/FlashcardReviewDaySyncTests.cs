using System.Text.Json.Nodes;
using Mnemo.Sync.Tests;
using Mnemo.Sync;
using Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class FlashcardReviewDaySyncTests
{
    private static readonly string Old = Hlc.Format(1000, 0, "a");
    private static readonly string New = Hlc.Format(2000, 0, "b");
    private const string DayId = "card-1/2026-10-24";

    private static JsonNode Node(string body) => JsonNode.Parse(body)!;

    private static string[] Uids(string body, string list) =>
        ((JsonArray)Node(body)[list]!).Select(r => r is JsonObject o ? (string)o["uid"]! : (string)r!).ToArray();

    private static string Merge(string local, string localHlc, string remote, string remoteHlc)
    {
        var one = FlashcardReviewDayBody.Merge(new SyncMergeInput(DayId, null, local, localHlc, remote, remoteHlc));
        var two = FlashcardReviewDayBody.Merge(new SyncMergeInput(DayId, null, remote, remoteHlc, local, localHlc));
        Assert.Equal(one, two);
        return one;
    }

    private static async Task<string> DayAfterOneReviewAsync(FlashcardSyncHarness h, DateTimeOffset at)
    {
        await h.ReviewAsync("card-1", "deck-1", at);
        return (await h.BodyAsync(FlashcardSyncKinds.ReviewDay, DayId))!;
    }

    [Fact]
    public void A_review_day_id_is_the_card_id_and_the_utc_date_of_the_answer()
    {
        Assert.Equal("card-1/2026-10-25", FlashcardReviewDayBody.EntityId("card-1", "2026-10-24T23:30:00-02:00"));
        Assert.Equal("card-1/2026-10-24", FlashcardReviewDayBody.EntityId("card-1", "2026-10-24T00:00:00.0000000Z"));
        Assert.True(FlashcardReviewDayBody.TrySplitId("a/b/2026-10-25", out var card));
        Assert.Equal("a/b", card);
        Assert.False(FlashcardReviewDayBody.TrySplitId("card-1/25.10.2026", out _));
    }

    [Fact]
    public async Task A_hint_built_from_a_stored_answer_names_the_day_a_partial_scan_returns()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        var reviewId = await h.ReviewAsync("card-1", "deck-1", FlashcardSyncHarness.Now);
        var at = (string)(await h.ScalarAsync("SELECT ReviewedAt FROM FlashcardReviews WHERE Id = $id;", ("$id", reviewId)))!;

        var hint = FlashcardReviewDayBody.EntityId("card-1", at);
        var read = await ((ISyncPartialScanAdapter)h[FlashcardSyncKinds.ReviewDay]).ScanAsync(new HashSet<string> { hint }, default);

        Assert.Equal(DayId, hint);
        Assert.Equal(hint, Assert.Single(read).Id);
    }

    [Fact]
    public async Task Undoing_a_review_leaves_a_tombstone_the_day_lists_instead_of_the_review()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        var prior = await h.Fc.Store.ReadAsync((c, ct) => h.Fc.Schedules.GetAsync(c, "card-1", ct));
        var reviewId = await h.ReviewAsync("card-1", "deck-1", FlashcardSyncHarness.Now);
        var uid = (string)(await h.ScalarAsync("SELECT Uid FROM FlashcardReviews WHERE Id = $id;", ("$id", reviewId)))!;
        Assert.Equal(new[] { uid }, Uids((await h.BodyAsync(FlashcardSyncKinds.ReviewDay, DayId))!, "reviews"));

        Assert.True(await h.Study().UndoReviewAsync("deck-1", prior!, reviewId, "2026-10-24", wasNewIntroduction: true));

        Assert.Equal(1, await h.CountAsync("SELECT COUNT(*) FROM FlashcardReviewUndone WHERE Uid = $uid AND CardId = 'card-1';", ("$uid", uid)));
        var body = (await h.BodyAsync(FlashcardSyncKinds.ReviewDay, DayId))!;
        Assert.Empty(Uids(body, "reviews"));
        Assert.Equal(new[] { uid }, Uids(body, "undone"));
    }

    [Fact]
    public async Task A_backup_restore_does_not_bring_back_an_undone_review()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        var prior = await h.Fc.Store.ReadAsync((c, ct) => h.Fc.Schedules.GetAsync(c, "card-1", ct));
        var reviewId = await h.ReviewAsync("card-1", "deck-1", FlashcardSyncHarness.Now);
        var log = (await h.Fc.Store.ReadAsync((c, ct) => h.Fc.Reviews.ListAllForDeckAsync(c, "deck-1", ct))).Single();
        await h.Study().UndoReviewAsync("deck-1", prior!, reviewId, "2026-10-24", wasNewIntroduction: true);

        var restored = await h.Fc.Store.WriteAsync((c, tx, ct) => h.Fc.Reviews.RestoreAsync(c, tx, log, ct));

        Assert.Equal(Mnemo.Core.Models.Flashcards.FlashcardReviewLog.Unassigned, restored);
        Assert.Equal(0, await h.CountAsync("SELECT COUNT(*) FROM FlashcardReviews;"));
    }

    [Fact]
    public async Task Clearing_a_deck_history_for_a_restore_leaves_no_tombstones()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        await h.ReviewAsync("card-1", "deck-1", FlashcardSyncHarness.Now);

        await h.Fc.Store.WriteAsync((c, tx, ct) => h.Fc.Reviews.DeleteForDeckAsync(c, tx, "deck-1", ct));

        Assert.Equal(0, await h.CountAsync("SELECT COUNT(*) FROM FlashcardReviewUndone;"));
    }

    [Fact]
    public async Task Two_devices_reviews_of_the_same_day_combine_and_an_undo_beats_a_kept_copy()
    {
        await using var a = new FlashcardSyncHarness();
        await using var b = new FlashcardSyncHarness();
        await a.SeedAsync();
        await b.SeedAsync();
        var mine = await DayAfterOneReviewAsync(a, FlashcardSyncHarness.Now);
        var theirs = await DayAfterOneReviewAsync(b, FlashcardSyncHarness.Now.AddHours(1));

        var union = Merge(mine, Old, theirs, New);
        Assert.Equal(2, Uids(union, "reviews").Length);

        var undoneUid = Uids(mine, "reviews")[0];
        var undone = FlashcardSyncHarness.With(FlashcardSyncHarness.With(mine, "reviews", new JsonArray()), "undone", new JsonArray(undoneUid));
        var merged = Merge(undone, Old, union, New);
        Assert.Equal(Uids(theirs, "reviews"), Uids(merged, "reviews"));
        Assert.Equal(new[] { undoneUid }, Uids(merged, "undone"));
    }

    [Fact]
    public async Task Applying_a_day_twice_writes_its_reviews_once()
    {
        await using var a = new FlashcardSyncHarness();
        await using var b = new FlashcardSyncHarness();
        await a.SeedAsync();
        await b.SeedAsync();
        var body = await DayAfterOneReviewAsync(a, FlashcardSyncHarness.Now);
        var adapter = b[FlashcardSyncKinds.ReviewDay];

        var first = await adapter.ApplyAsync(DayId, body, null, default);
        var second = await adapter.ApplyAsync(DayId, body, first.StoredBody, default);

        Assert.Equal(body, first.StoredBody);
        Assert.Equal(body, second.StoredBody);
        Assert.Equal(1, await b.CountAsync("SELECT COUNT(*) FROM FlashcardReviews;"));
    }

    [Fact]
    public async Task A_day_brings_the_settings_its_reviews_were_scheduled_under()
    {
        await using var a = new FlashcardSyncHarness();
        await using var b = new FlashcardSyncHarness();
        await a.SeedAsync();
        await b.SeedAsync();
        var body = await DayAfterOneReviewAsync(a, FlashcardSyncHarness.Now);
        var json = (string)(await a.ScalarAsync("SELECT Json FROM FlashcardSchedulingParams WHERE Id = 'params-1';"))!;
        Assert.Equal(json, (string?)Node(body)["params"]!["params-1"]);

        var result = await b[FlashcardSyncKinds.ReviewDay].ApplyAsync(DayId, body, null, default);

        Assert.Equal(body, result.StoredBody);
        Assert.Equal(json, await b.ScalarAsync("SELECT Json FROM FlashcardSchedulingParams WHERE Id = 'params-1';"));
    }

    [Fact]
    public async Task A_day_merged_with_itself_is_unchanged()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        var body = await DayAfterOneReviewAsync(h, FlashcardSyncHarness.Now);

        Assert.Equal(body, FlashcardReviewDayBody.Merge(new SyncMergeInput(DayId, null, body, Old, body, New)));
    }

    [Fact]
    public async Task A_day_for_a_card_that_has_not_arrived_waits()
    {
        await using var a = new FlashcardSyncHarness();
        await using var b = new FlashcardSyncHarness();
        await a.SeedAsync();
        var body = await DayAfterOneReviewAsync(a, FlashcardSyncHarness.Now);

        Assert.Equal(SyncApplyStatus.MissingDependency, (await b[FlashcardSyncKinds.ReviewDay].ApplyAsync(DayId, body, null, default)).Status);
    }

    [Fact]
    public async Task A_review_undone_here_is_not_put_back_by_a_day_that_still_has_it()
    {
        await using var a = new FlashcardSyncHarness();
        await using var b = new FlashcardSyncHarness();
        await a.SeedAsync();
        await b.SeedAsync();
        var body = await DayAfterOneReviewAsync(a, FlashcardSyncHarness.Now);
        var uid = Uids(body, "reviews")[0];
        await b.ExecAsync("INSERT INTO FlashcardReviewUndone (Uid, CardId, ReviewedAt, UndoneAt) VALUES ($uid, 'card-1', $at, $at);",
            ("$uid", uid), ("$at", FlashcardSyncHarness.Ts(FlashcardSyncHarness.Now)));
        var current = await b.BodyAsync(FlashcardSyncKinds.ReviewDay, DayId);

        var result = await b[FlashcardSyncKinds.ReviewDay].ApplyAsync(DayId, body, current, default);

        Assert.Equal(SyncApplyStatus.Applied, result.Status);
        Assert.Equal(0, await b.CountAsync("SELECT COUNT(*) FROM FlashcardReviews;"));
        Assert.Equal(new[] { uid }, Uids(result.StoredBody!, "undone"));
    }

    [Fact]
    public async Task A_remote_undo_removes_the_review_and_records_the_tombstone_here()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        var body = await DayAfterOneReviewAsync(h, FlashcardSyncHarness.Now);
        var uid = Uids(body, "reviews")[0];
        var undone = FlashcardSyncHarness.With(
            FlashcardSyncHarness.With(FlashcardSyncHarness.With(body, "reviews", new JsonArray()), "undone", new JsonArray(uid)), "params", new JsonObject());

        var result = await h[FlashcardSyncKinds.ReviewDay].ApplyAsync(DayId, undone, body, default);

        Assert.Equal(undone, result.StoredBody);
        Assert.Equal(0, await h.CountAsync("SELECT COUNT(*) FROM FlashcardReviews;"));
        Assert.Equal(1, await h.CountAsync("SELECT COUNT(*) FROM FlashcardReviewUndone;"));
    }

    [Fact]
    public async Task Days_of_a_card_in_the_trash_are_not_listed_and_their_removal_is_not_direct()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        var body = await DayAfterOneReviewAsync(h, FlashcardSyncHarness.Now);
        await h.Fc.Trash.DeleteAsync(new[] { new Mnemo.Core.Models.Trash.TrashDeleteRequest("card", "card-1") });

        Assert.Empty(await h.ScanAsync(FlashcardSyncKinds.ReviewDay));
        Assert.False(h[FlashcardSyncKinds.ReviewDay].CountsAsDirectDelete(DayId, body));
        Assert.Equal(1, await h.CountAsync("SELECT COUNT(*) FROM FlashcardReviews;"));
    }
}
