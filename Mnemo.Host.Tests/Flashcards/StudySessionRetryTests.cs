using System.Net;
using System.Net.Http.Json;
using Mnemo.Host.Contracts;
using Xunit;

namespace Mnemo.Host.Tests.Flashcards;

public sealed class StudySessionRetryTests
{
    [Fact]
    public async Task AStaleChoiceReturnsTheGradeThatActuallyCounted()
    {
        await using var h = new StudySessionHttpHarness();
        var session = await StartAsync(h, "alpha");
        var cardId = Assert.IsType<CardDto>(session.Current).Id;
        var path = $"/api/study/sessions/{session.SessionId}/grade";
        await SendAsync(h, path, new { cardId, grade = "Again", revision = 0 });

        using var stale = await h.Client.PostAsJsonAsync(path, new { cardId, grade = "good", revision = 0 });
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        var body = await stale.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        Assert.Single(await h.ReadReviewsAsync(session.DeckId));
        Assert.Equal("again", body.GetProperty("lastGrade").GetString());
    }

    [Fact]
    public async Task RepeatedGradeOnTheSameLearningCardWritesOnceUntilTheNextTurn()
    {
        await using var h = new StudySessionHttpHarness();
        var session = await StartAsync(h, "alpha");
        var cardId = Assert.IsType<CardDto>(session.Current).Id;
        var path = $"/api/study/sessions/{session.SessionId}/grade";
        var command = new { cardId, grade = "good", revision = 0 };

        var first = await SendAsync(h, path, command);
        Assert.Equal(cardId, first.Current?.Id);
        var saved = await h.ReadScheduleAsync(cardId);
        var replay = await SendAsync(h, path, command, HttpStatusCode.Conflict);

        Assert.Equal(1, replay.Graded);
        Assert.Single(await h.ReadReviewsAsync(session.DeckId));
        Assert.Equal(saved, await h.ReadScheduleAsync(cardId));
        var again = await SendAsync(h, path, new { cardId, grade = "good", revision = 1 });
        Assert.Equal(2, again.Graded);
        Assert.Equal(2, (await h.ReadReviewsAsync(session.DeckId)).Count);
    }

    [Fact]
    public async Task RepeatedUndoCannotRemoveThePreviousReview()
    {
        await using var h = new StudySessionHttpHarness();
        var session = await StartAsync(h, "alpha", "beta");
        var path = $"/api/study/sessions/{session.SessionId}";
        var first = await SendAsync(h, $"{path}/grade", new { cardId = session.Current?.Id, grade = "easy", revision = 0 });
        await SendAsync(h, $"{path}/grade", new { cardId = first.Current?.Id, grade = "easy", revision = 1 });
        await SendAsync(h, $"{path}/undo", new { revision = 2 });

        var replay = await SendAsync(h, $"{path}/undo", new { revision = 2 }, HttpStatusCode.Conflict);

        Assert.Equal(1, replay.Graded);
        Assert.Null(replay.LastGrade);
        Assert.Equal(session.Current?.Id, Assert.Single(await h.ReadReviewsAsync(session.DeckId)).CardId);
        var last = await SendAsync(h, $"{path}/undo", new { revision = 3 });
        Assert.Equal(0, last.Graded);
        Assert.Empty(await h.ReadReviewsAsync(session.DeckId));
    }

    [Fact]
    public async Task ACommandWithoutARevisionCannotWrite()
    {
        await using var h = new StudySessionHttpHarness();
        var session = await StartAsync(h, "alpha");
        var path = $"/api/study/sessions/{session.SessionId}";

        var grade = await h.Client.PostAsJsonAsync($"{path}/grade", new { cardId = session.Current?.Id, grade = "good" });
        var undo = await h.Client.PostAsJsonAsync($"{path}/undo", new { });

        Assert.Equal(HttpStatusCode.BadRequest, grade.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, undo.StatusCode);
        Assert.Empty(await h.ReadReviewsAsync(session.DeckId));
    }

    private static async Task<StudySessionDto> StartAsync(StudySessionHttpHarness h, params string[] cards)
    {
        await h.StartAsync();
        var (deckId, _) = await h.SeedDeckAsync(cards);
        return await SendAsync(h, "/api/study/sessions", new { deckId, mode = "review" });
    }

    private static async Task<StudySessionDto> SendAsync(
        StudySessionHttpHarness h, string path, object body, HttpStatusCode status = HttpStatusCode.OK)
    {
        using var response = await h.Client.PostAsJsonAsync(path, body);
        Assert.Equal(status, response.StatusCode);
        return Assert.IsType<StudySessionDto>(await response.Content.ReadFromJsonAsync<StudySessionDto>());
    }
}
