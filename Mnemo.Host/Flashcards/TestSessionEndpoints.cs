using System.Runtime.InteropServices;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Infrastructure.Services.Statistics;

namespace Mnemo.Host.Flashcards;

/// <remarks>Effort is recorded once any card is graded. The attempt is recorded only when the test finishes.</remarks>
public static class TestSessionEndpoints
{
    /// <summary>A larger deck is truncated because a test is one session.</summary>
    private const int MaxCards = 2000;

    private const int TrendLength = 10;

    /// <summary>Mirrors the service's own default.</summary>
    private const int DefaultTrendLength = 20;

    public static void MapFlashcardTests(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/decks/{deckId}/test-queue", GetQueueAsync);
        endpoints.MapPost("/api/decks/{deckId}/test-queue/retake", GetRetakeQueueAsync);
        endpoints.MapPost("/api/decks/{deckId}/test-attempts", RecordAttemptAsync);
        endpoints.MapPost("/api/decks/{deckId}/test-activity", RecordActivityAsync);
        endpoints.MapGet("/api/decks/{deckId}/test-summary", GetSummaryAsync);
        endpoints.MapGet("/api/decks/{deckId}/test-trend", GetTrendAsync);
    }

    private static async Task<IResult> GetQueueAsync(
        string deckId,
        IFlashcardCardService cards,
        IFlashcardLibraryService library,
        IFlashcardPresetService presets,
        IFlashcardFactService facts,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(deckId))
            return Results.BadRequest(new ErrorDto("deck_required", "A test must name a deck."));

        var queue = await BuildQueueAsync(deckId, onlyIds: null, cards, library, presets, facts, cancellationToken).ConfigureAwait(false);
        return queue is null
            ? Results.NotFound(new ErrorDto("unknown_deck", $"No deck '{deckId}'."))
            : Results.Ok(queue);
    }

    /// <summary>The queue is rebuilt from the deck so a card suspended or deleted since the first run drops out.</summary>
    private static async Task<IResult> GetRetakeQueueAsync(
        string deckId,
        RetakeTestQueueDto body,
        IFlashcardCardService cards,
        IFlashcardLibraryService library,
        IFlashcardPresetService presets,
        IFlashcardFactService facts,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(deckId))
            return Results.BadRequest(new ErrorDto("deck_required", "A test must name a deck."));

        if (body?.CardIds is null || body.CardIds.Count == 0)
            return Results.BadRequest(new ErrorDto("no_cards", "A retake must name the cards to run again."));

        var wanted = body.CardIds.ToHashSet(StringComparer.Ordinal);
        var queue = await BuildQueueAsync(deckId, wanted, cards, library, presets, facts, cancellationToken).ConfigureAwait(false);
        return queue is null
            ? Results.NotFound(new ErrorDto("unknown_deck", $"No deck '{deckId}'."))
            : Results.Ok(queue);
    }

    /// <summary>The state filter is applied here because All includes suspended rows.</summary>
    private static async Task<TestQueueDto?> BuildQueueAsync(
        string deckId,
        IReadOnlySet<string>? onlyIds,
        IFlashcardCardService cards,
        IFlashcardLibraryService library,
        IFlashcardPresetService presets,
        IFlashcardFactService facts,
        CancellationToken cancellationToken)
    {
        var deck = await library.GetDeckAsync(deckId, cancellationToken).ConfigureAwait(false);
        if (deck is null)
            return null;

        var preset = await presets.GetPresetAsync(deck.Header.PresetId, cancellationToken).ConfigureAwait(false);

        var page = await cards
            .ListCardsAsync(
                new FlashcardCardQuery(deckId, State: FlashcardCardStateFilter.All, Sort: FlashcardCardSort.Due, Limit: MaxCards),
                cancellationToken)
            .ConfigureAwait(false);

        var reader = new OcclusionPayloadReader(facts);
        var active = new List<CardDto>();
        foreach (var view in page.Items.Where(v =>
                     v.Card.State == FlashcardCardState.Active && (onlyIds is null || onlyIds.Contains(v.Card.Id))))
        {
            var occlusion = await reader.ReadAsync(view.Card, cancellationToken).ConfigureAwait(false);
            active.Add(CardDto.FromModel(view.Card) with { Occlusion = occlusion });
        }

        if (preset?.ShuffleOrder == true)
            Random.Shared.Shuffle(CollectionsMarshal.AsSpan(active));

        return new TestQueueDto(deckId, deck.Name, DateTimeOffset.UtcNow, active);
    }

    /// <summary>The summary is read after the write so its latest attempt is this one.</summary>
    private static async Task<IResult> RecordAttemptAsync(
        string deckId,
        RecordTestAttemptDto body,
        IFlashcardStatsService stats,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(deckId))
            return Results.BadRequest(new ErrorDto("deck_required", "An attempt must name a deck."));

        if (body.GotIt < 0 || body.Close < 0 || body.Missed < 0)
            return Results.BadRequest(new ErrorDto("invalid_tally", "A tally cannot be negative."));

        var tested = body.GotIt + body.Close + body.Missed;
        if (tested <= 0)
            return Results.BadRequest(new ErrorDto("nothing_tested", "Nothing was graded, so there is no score."));

        var completedAt = DateTimeOffset.UtcNow;
        // A Close counts half as FlashcardTestAttempt.ScorePct documents.
        var scorePct = (body.GotIt + body.Close * 0.5) / tested * 100.0;

        var attempt = new FlashcardTestAttempt(
            Guid.NewGuid().ToString("N"),
            deckId,
            body.StartedAt,
            completedAt,
            tested,
            body.GotIt,
            body.Close,
            body.Missed,
            scorePct);

        await stats.RecordTestAttemptAsync(attempt, cancellationToken).ConfigureAwait(false);

        var summary = await stats.GetTestSummaryAsync(deckId, cancellationToken).ConfigureAwait(false);
        var trend = await stats.GetTestTrendAsync(deckId, TrendLength, cancellationToken).ConfigureAwait(false);

        return Results.Ok(new TestResultDto(
            scorePct,
            summary.DeltaVsPrevious,
            summary.HasAttempts,
            summary.BestScorePct,
            trend.Select(a => Math.Clamp(a.ScorePct, 0d, 100d)).ToArray()));
    }

    /// <summary>Answers for an unknown deck rather than 404 to match the other stat reads on a deck route.</summary>
    private static async Task<IResult> GetSummaryAsync(
        string deckId,
        IFlashcardStatsService stats,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(deckId))
            return Results.BadRequest(new ErrorDto("deck_required", "A summary must name a deck."));

        var summary = await stats.GetTestSummaryAsync(deckId, cancellationToken).ConfigureAwait(false);
        return Results.Ok(TestSummaryDto.FromModel(summary));
    }

    /// <summary>The service clamps how many it hands out. An oversized request is answered rather than refused.</summary>
    private static async Task<IResult> GetTrendAsync(
        string deckId,
        int? lastN,
        IFlashcardStatsService stats,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(deckId))
            return Results.BadRequest(new ErrorDto("deck_required", "A trend must name a deck."));

        var attempts = await stats
            .GetTestTrendAsync(deckId, lastN ?? DefaultTrendLength, cancellationToken)
            .ConfigureAwait(false);

        return Results.Ok(attempts.Select(TestAttemptDto.FromModel).ToArray());
    }

    /// <summary>Repeats are harmless because the recorder ignores a zero count.</summary>
    private static async Task<IResult> RecordActivityAsync(
        string deckId,
        RecordTestActivityDto body,
        IFlashcardLibraryService library,
        IStatisticsManager statistics,
        IStudyDayService studyDay,
        ILoggerService logger,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(deckId) || body.CardsTested <= 0)
            return Results.NoContent();

        var deck = await library.GetDeckAsync(deckId, cancellationToken).ConfigureAwait(false);
        var completedAt = DateTimeOffset.UtcNow;

        await StatisticsRecorder.RecordFlashcardActivityAsync(
            statistics,
            logger,
            studyDay,
            deckId,
            deck?.Name,
            FlashcardWire.SessionMode(FlashcardSessionMode.Test),
            body.CardsTested,
            // Rounds away from zero to match the desktop.
            (int)Math.Round((completedAt - body.StartedAt).TotalMinutes, MidpointRounding.AwayFromZero),
            completedAt).ConfigureAwait(false);

        return Results.NoContent();
    }
}
