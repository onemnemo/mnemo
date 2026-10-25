using System.Text.Json.Nodes;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;
using Mnemo.Infrastructure.Services.Sync.Merge;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class FlashcardScheduleSyncTests
{
    private static readonly string Old = Hlc.Format(1000, 0, "a");
    private static readonly string New = Hlc.Format(2000, 0, "b");

    private static string Schedule(string? uid, string? reviewedAt, int reps, string? buried = null)
    {
        var node = new JsonObject { ["dueDate"] = "2026-11-01T00:00:00.0000000+00:00", ["reps"] = reps, ["lapses"] = 0, ["fsrsState"] = 2, ["learningStepIndex"] = 0 };
        if (uid is not null)
            node["lastReviewUid"] = uid;
        if (reviewedAt is not null)
            node["lastReviewedAt"] = reviewedAt;
        if (buried is not null)
            node["buriedUntil"] = buried;
        return JsonMerge.Canonical(node);
    }

    /// <summary>Merges both ways round and checks they agree.</summary>
    private static JsonNode Merge(string local, string localHlc, string remote, string remoteHlc)
    {
        var one = FlashcardScheduleMerge.Merge(new SyncMergeInput("c", null, local, localHlc, remote, remoteHlc));
        var two = FlashcardScheduleMerge.Merge(new SyncMergeInput("c", null, remote, remoteHlc, local, localHlc));
        Assert.Equal(one, two);
        return JsonNode.Parse(one)!;
    }

    [Fact]
    public void The_same_last_review_takes_the_newer_stamp()
    {
        var merged = Merge(Schedule("r1", "2026-10-01T10:00:00.0000000+00:00", 4), Old, Schedule("r1", "2026-10-01T10:00:00.0000000+00:00", 5), New);

        Assert.Equal(5, (int)merged["reps"]!);
    }

    [Fact]
    public void The_later_review_wins_even_under_an_older_stamp()
    {
        var merged = Merge(Schedule("r2", "2026-10-03T10:00:00.0000000+00:00", 7), Old, Schedule("r1", "2026-10-02T10:00:00.0000000+00:00", 5), New);

        Assert.Equal("r2", (string?)merged["lastReviewUid"]);
        Assert.Equal(7, (int)merged["reps"]!);
    }

    [Fact]
    public void Two_reviews_at_the_same_instant_take_the_newer_stamp()
    {
        var merged = Merge(Schedule("r2", "2026-10-03T10:00:00.0000000+00:00", 7), Old, Schedule("r1", "2026-10-03T10:00:00.0000000+00:00", 5), New);

        Assert.Equal("r1", (string?)merged["lastReviewUid"]);
    }

    [Fact]
    public void A_schedule_merged_with_itself_is_unchanged()
    {
        var body = Schedule("r1", "2026-10-03T10:00:00.0000000+00:00", 7, buried: "2026-10-04T04:00:00.0000000+00:00");

        Assert.Equal(body, FlashcardScheduleMerge.Merge(new SyncMergeInput("c", null, body, Old, body, New)));
    }

    [Fact]
    public async Task A_remote_schedule_delete_for_a_live_card_is_ignored()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        var body = (await h.BodyAsync(FlashcardSyncKinds.Schedule, "card-1"))!;

        var result = await h[FlashcardSyncKinds.Schedule].ApplyAsync("card-1", null, body, default);

        Assert.Equal(body, result.StoredBody);
        Assert.Equal(body, await h.BodyAsync(FlashcardSyncKinds.Schedule, "card-1"));
    }

    [Fact]
    public void A_reset_against_a_review_takes_the_newer_stamp()
    {
        var merged = Merge(Schedule("r1", "2026-10-03T10:00:00.0000000+00:00", 7), Old, Schedule(null, null, 0), New);

        Assert.Equal(0, (int)merged["reps"]!);
        Assert.Null(merged["lastReviewUid"]);
    }

    [Fact]
    public void The_later_hold_survives_whichever_side_wins()
    {
        var merged = Merge(
            Schedule("r2", "2026-10-03T10:00:00.0000000+00:00", 7, buried: "2026-10-04T04:00:00.0000000+00:00"), Old,
            Schedule("r1", "2026-10-02T10:00:00.0000000+00:00", 5, buried: "2026-10-09T04:00:00.0000000+00:00"), New);

        Assert.Equal("r2", (string?)merged["lastReviewUid"]);
        Assert.Equal("2026-10-09T04:00:00.0000000+00:00", (string?)merged["buriedUntil"]);

        var oneSided = Merge(Schedule("r1", null, 1, buried: "2026-10-09T04:00:00.0000000+00:00"), New, Schedule("r1", null, 2), Old);
        Assert.Equal("2026-10-09T04:00:00.0000000+00:00", (string?)oneSided["buriedUntil"]);
    }

    [Fact]
    public async Task A_schedule_waits_for_its_card_and_writes_only_the_schedule()
    {
        await using var a = new FlashcardSyncHarness();
        await using var b = new FlashcardSyncHarness();
        await a.SeedAsync();
        await a.ReviewAsync("card-1", "deck-1", FlashcardSyncHarness.Now);
        var schedule = (await a.BodyAsync(FlashcardSyncKinds.Schedule, "card-1"))!;
        var adapter = b[FlashcardSyncKinds.Schedule];

        Assert.Equal(SyncApplyStatus.MissingDependency, (await adapter.ApplyAsync("card-1", schedule, null, default)).Status);

        await b.SeedAsync();
        var current = await b.BodyAsync(FlashcardSyncKinds.Schedule, "card-1");
        var card = await b.BodyAsync(FlashcardSyncKinds.Card, "card-1");
        var applied = await adapter.ApplyAsync("card-1", schedule, current, default);

        Assert.Equal(schedule, applied.StoredBody);
        Assert.Equal(card, await b.BodyAsync(FlashcardSyncKinds.Card, "card-1"));
    }
}
