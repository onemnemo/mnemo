using System;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Storage;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

public sealed class FlashcardSessionVanishedCardTests
{
    private static readonly DateTimeOffset Now = new(2026, 3, 5, 9, 30, 0, TimeSpan.Zero);

    [Fact]
    public async Task GradingAHardDeletedCard_DropsItAndMovesOn()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await SeedAsync(h, 3);
        var session = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        Assert.Equal("c1", session.Current!.Card.Id);

        await HardDeleteAsync(h, "c1");
        Assert.False(await session.GradeAsync(FlashcardReviewGrade.Easy));

        Assert.Equal("c2", session.Current!.Card.Id);
        Assert.Equal(2, session.Progress.Total);
        Assert.Equal(0, session.Progress.Completed);
        Assert.False(await session.UndoAsync());

        await session.GradeAsync(FlashcardReviewGrade.Easy);
        Assert.Equal("c3", session.Current!.Card.Id);
    }

    [Fact]
    public async Task UndoOfAHardDeletedCard_ReversesItsGradeWithoutBringingItBack()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await SeedAsync(h, 3);
        var session = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Easy);
        await session.GradeAsync(FlashcardReviewGrade.Easy);

        await HardDeleteAsync(h, "c2");

        Assert.True(await session.UndoAsync());
        Assert.Equal("c3", session.Current!.Card.Id);
        Assert.Equal(2, session.Progress.Total);
        Assert.Equal(1, session.Progress.Completed);
        Assert.Equal(1, await ReviewCountAsync(h, deckId));
        Assert.Equal(FlashcardFsrsState.Review, (await Study(h).GetScheduleAsync("c1"))!.FsrsState);

        Assert.True(await session.UndoAsync());
        Assert.Equal("c1", session.Current!.Card.Id);
        Assert.Equal(FlashcardFsrsState.New, (await Study(h).GetScheduleAsync("c1"))!.FsrsState);
    }

    [Fact]
    public async Task AHardDeletedCardWaitingOnAStep_LeavesTheTotalOnce()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await SeedAsync(h, 1);
        var session = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Again);
        Assert.Equal("c1", session.Current!.Card.Id);

        await HardDeleteAsync(h, "c1");
        Assert.False(await session.GradeAsync(FlashcardReviewGrade.Good));
        Assert.Equal(0, session.Progress.Total);

        Assert.True(await session.UndoAsync());
        Assert.Equal(0, session.Progress.Total);
        Assert.Equal(0, session.Progress.Completed);
        Assert.True(session.IsFinished);
    }

    [Fact]
    public async Task UndoOfATrashedCard_StillRestoresItsSchedule()
    {
        await using var h = new FlashcardStoreHarness(Now);
        var deckId = await SeedAsync(h, 2);
        var session = await Study(h).StartSessionAsync(new FlashcardSessionRequest(deckId, FlashcardSessionMode.Review));
        await session.GradeAsync(FlashcardReviewGrade.Easy);

        await h.Store.WriteAsync((conn, tx, ct) => SqliteCommands.ExecuteAsync(conn, tx, "UPDATE FlashcardCards SET TrashId = 'trash-1' WHERE Id = 'c1';", ct));
        Assert.True(await session.UndoAsync());

        Assert.Equal(FlashcardFsrsState.New, (await Study(h).GetScheduleAsync("c1"))!.FsrsState);
        Assert.Equal(0, await ReviewCountAsync(h, deckId));
    }

    private static Task<int> ReviewCountAsync(FlashcardStoreHarness h, string deckId) =>
        h.Store.ReadAsync((conn, ct) => h.Reviews.CountForDeckAsync(conn, deckId, ct));

    private static Task HardDeleteAsync(FlashcardStoreHarness h, string cardId) =>
        h.Store.WriteAsync((conn, tx, ct) => h.Cards.DeleteManyAsync(conn, tx, [cardId], ct));

    private static async Task<string> SeedAsync(FlashcardStoreHarness h, int count)
    {
        var deckId = await h.SeedDeckAsync();
        for (var i = 1; i <= count; i++)
            await h.AddCardAsync(
                FlashcardStoreHarness.Card($"c{i}", deckId, $"Q{i}", "A"),
                FlashcardSchedule.NewFor($"c{i}", Now.AddTicks(i)));
        return deckId;
    }

    private static FlashcardStudyService Study(FlashcardStoreHarness h) =>
        new(h.Store, h.Decks, h.Schedules, h.Presets, h.Reviews, h.DailyStats, h.Cards, h.Facts, new FsrsScheduler(h.Clock), h.Clock);
}
