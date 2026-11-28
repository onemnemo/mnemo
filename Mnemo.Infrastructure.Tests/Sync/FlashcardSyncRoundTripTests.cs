using Mnemo.Core.Models.Trash;
using Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;
using Mnemo.Sync.Tests;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class FlashcardSyncRoundTripTests
{
    private readonly FakeSyncStore _remote = new();
    private readonly ManualTimeProvider _time = new();

    private FlashcardSyncDevice Device(string id) => new(id, _remote, _time);

    private static async Task<Dictionary<string, Dictionary<string, string>>> EverythingAsync(FlashcardSyncHarness h)
    {
        var all = new Dictionary<string, Dictionary<string, string>>(StringComparer.Ordinal);
        foreach (var kind in h.Adapters.Keys.Order(StringComparer.Ordinal))
            all[kind] = await h.ScanAsync(kind);
        return all;
    }

    /// <summary>A deck with three cards, two of them made from facts.</summary>
    private static async Task SeedBigDeckAsync(FlashcardSyncHarness h)
    {
        await h.SeedAsync();
        await h.SeedFactAsync("fact-2", "deck-1");
        await h.SeedCardAsync("card-2", "deck-1", "fact-2", "front");
        await h.SeedCardAsync("card-3", "deck-1", null, null);
    }

    private static Task TrashDeckAsync(FlashcardSyncHarness h) =>
        h.Fc.Trash.DeleteAsync(new[] { new TrashDeleteRequest("deck", "deck-1") });

    [Fact]
    public async Task A_studied_card_reaches_another_device_and_an_undo_follows_it()
    {
        await using var a = Device("a");
        await using var b = Device("b");

        await a.H.SeedAsync();
        var prior = await a.H.Fc.Store.ReadAsync((c, ct) => a.H.Fc.Schedules.GetAsync(c, "card-1", ct));
        var reviewId = await a.H.ReviewAsync("card-1", "deck-1", FlashcardSyncHarness.Now);
        await FlashcardSyncDevice.SettleAsync(a, b);

        Assert.Equal(await EverythingAsync(a.H), await EverythingAsync(b.H));
        Assert.Single(await b.H.ScanAsync(FlashcardSyncKinds.Card));
        Assert.Equal(1, await b.H.CountAsync("SELECT COUNT(*) FROM FlashcardReviews WHERE CardId = 'card-1';"));
        Assert.Equal(
            await a.H.ScalarAsync("SELECT Uid FROM FlashcardReviews;"),
            await b.H.ScalarAsync("SELECT Uid FROM FlashcardReviews;"));

        Assert.True(await a.H.Study().UndoReviewAsync("deck-1", prior!, reviewId, "2026-10-24", wasNewIntroduction: true));
        await FlashcardSyncDevice.SettleAsync(a, b);

        Assert.Equal(0, await b.H.CountAsync("SELECT COUNT(*) FROM FlashcardReviews;"));
        Assert.Equal(1, await b.H.CountAsync("SELECT COUNT(*) FROM FlashcardReviewUndone;"));
        Assert.Equal(await EverythingAsync(a.H), await EverythingAsync(b.H));
    }

    [Fact]
    public async Task A_deck_deleted_on_one_device_lands_as_one_deck_entry_on_the_other()
    {
        await using var a = Device("a");
        await using var b = Device("b");
        await SeedBigDeckAsync(a.H);
        await FlashcardSyncDevice.SettleAsync(a, b);
        Assert.Equal(3, (await b.H.ScanAsync(FlashcardSyncKinds.Card)).Count);

        await TrashDeckAsync(a.H);
        await FlashcardSyncDevice.SettleAsync(a, b);

        var entry = Assert.Single(await b.H.Fc.HeldAsync());
        Assert.Equal("deck", entry.Kind);
        Assert.Empty(await b.H.ScanAsync(FlashcardSyncKinds.Card));
        Assert.Equal(0, (await b.RunAsync()).Emitted);
        Assert.Equal(0, (await a.RunAsync()).Emitted);

        await b.H.Fc.Trash.RestoreAsync(new[] { entry.Id });

        Assert.Equal(3, (await b.H.ScanAsync(FlashcardSyncKinds.Card)).Count);
        Assert.Equal(2, (await b.H.ScanAsync(FlashcardSyncKinds.Fact)).Count);
    }

    [Fact]
    public async Task A_deck_restored_on_one_device_comes_back_on_the_other_and_keeps_syncing()
    {
        await using var a = Device("a");
        await using var b = Device("b");
        await SeedBigDeckAsync(a.H);
        await FlashcardSyncDevice.SettleAsync(a, b);
        await TrashDeckAsync(a.H);
        await FlashcardSyncDevice.SettleAsync(a, b);

        await a.H.Fc.Trash.RestoreAsync(new[] { Assert.Single(await a.H.Fc.HeldAsync()).Id });
        await FlashcardSyncDevice.SettleAsync(a, b);

        Assert.Empty(await b.H.Fc.HeldAsync());
        Assert.Single(await b.H.ScanAsync(FlashcardSyncKinds.Deck));
        Assert.Equal(3, (await b.H.ScanAsync(FlashcardSyncKinds.Card)).Count);

        await a.H.SeedCardAsync("card-4", "deck-1", null, null);
        await FlashcardSyncDevice.SettleAsync(a, b);

        Assert.Contains("card-4", (await b.H.ScanAsync(FlashcardSyncKinds.Card)).Keys);
        Assert.Equal(await EverythingAsync(a.H), await EverythingAsync(b.H));
    }

    [Fact]
    public async Task A_day_reviewed_under_settings_the_other_device_dropped_does_not_stall()
    {
        await using var a = Device("a");
        await using var b = Device("b");
        await a.H.SeedAsync();
        var prior = await a.H.Fc.Store.ReadAsync((c, ct) => a.H.Fc.Schedules.GetAsync(c, "card-1", ct));
        var reviewId = await a.H.ReviewAsync("card-1", "deck-1", FlashcardSyncHarness.Now);
        await FlashcardSyncDevice.SettleAsync(a, b);
        await a.H.Study().UndoReviewAsync("deck-1", prior!, reviewId, "2026-10-24", wasNewIntroduction: true);
        await FlashcardSyncDevice.SettleAsync(a, b);
        Assert.Equal(0, await a.H.CountAsync("SELECT COUNT(*) FROM FlashcardSchedulingParams;"));

        await b.H.ReviewAsync("card-1", "deck-1", FlashcardSyncHarness.Now.AddHours(1));
        await FlashcardSyncDevice.SettleAsync(a, b);

        Assert.Equal(0, (await a.RunAsync()).Pending);
        Assert.Equal(1, await a.H.CountAsync("SELECT COUNT(*) FROM FlashcardReviews;"));
        Assert.Equal(1, await a.H.CountAsync("SELECT COUNT(*) FROM FlashcardSchedulingParams WHERE Id = 'params-1';"));
        Assert.Equal(await a.H.ScanAsync(FlashcardSyncKinds.ReviewDay), await b.H.ScanAsync(FlashcardSyncKinds.ReviewDay));
    }
}
