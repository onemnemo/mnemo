using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Infrastructure.Services.Statistics;

namespace Mnemo.Host.Flashcards;

/// <summary>Each call returns the whole session state so the screen re-renders from one payload.</summary>
/// <remarks>Review commits each grade in its own transaction so an abandoned session loses no graded card. Cram writes no schedule.</remarks>
public static class StudySessionEndpoints
{
    public static void MapFlashcardStudySessions(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/study/sessions", StartAsync);
        endpoints.MapGet("/api/study/sessions/{sessionId}", GetSessionAsync);
        endpoints.MapPost("/api/study/sessions/{sessionId}/grade", GradeAsync);
        endpoints.MapPost("/api/study/sessions/{sessionId}/undo", UndoAsync);
        endpoints.MapPost("/api/study/sessions/{sessionId}/drop", DropAsync);
        endpoints.MapDelete("/api/study/sessions/{sessionId}", EndAsync);
    }

    private static async Task<IResult> StartAsync(
        StartStudySessionDto body,
        StudySessionRegistry registry,
        IFlashcardStudyService study,
        IFlashcardLibraryService library,
        IFlashcardPresetService presets,
        IStatisticsManager statistics,
        IStudyDayService studyDay,
        IFlashcardFactService facts,
        ILoggerService logger,
        CancellationToken cancellationToken)
    {
        await SweepAsync(registry, statistics, studyDay, logger).ConfigureAwait(false);

        if (!FlashcardWire.TryParseSessionMode(body.Mode, out var mode))
            return Results.BadRequest(new ErrorDto("invalid_mode", $"Unknown study mode '{body.Mode}'."));

        // The study service throws for test practice. It is refused here.
        if (mode == FlashcardSessionMode.Test)
            return Results.BadRequest(new ErrorDto("unsupported_mode", "Test practice does not use a study session."));

        // An absent deck id would otherwise surface as an opaque 500 from the driver.
        if (string.IsNullOrWhiteSpace(body.DeckId))
            return Results.BadRequest(new ErrorDto("deck_required", "A study session must name a deck."));

        var deck = await library.GetDeckAsync(body.DeckId, cancellationToken).ConfigureAwait(false);
        if (deck is null)
            return Results.NotFound(new ErrorDto("unknown_deck", $"No deck '{body.DeckId}'."));

        // Scope is pinned for Review because the engine ignores it there.
        var scope = mode == FlashcardSessionMode.Review
            ? FlashcardSessionScope.Due
            : FlashcardWire.ParseSessionScope(body.Scope);

        if (body.AheadDays is { } ahead && (mode != FlashcardSessionMode.Review || ahead is < 1 or > 90))
            return Results.BadRequest(new ErrorDto("invalid_ahead", "Ahead takes 1 to 90 days and only applies to a review."));

        // Superseding and registering must look atomic to another start on this deck.
        var entry = await registry.StartExclusiveAsync(body.DeckId, async () =>
        {
            foreach (var superseded in registry.RemoveForDeck(body.DeckId))
                await EndEntryAsync(superseded, DateTimeOffset.UtcNow, statistics, studyDay, logger).ConfigureAwait(false);

            var session = await study
                .StartSessionAsync(new FlashcardSessionRequest(body.DeckId, mode, scope, body.AheadDays), cancellationToken)
                .ConfigureAwait(false);

            // The engine does not hold auto-reveal. It is resolved here for the first paint.
            var preset = await presets.GetPresetAsync(deck.Header.PresetId, cancellationToken).ConfigureAwait(false);
            return registry.Add(
                session, deck.Name, scope, preset?.AutoReveal ?? FlashcardAutoReveal.Off, DateTimeOffset.UtcNow);
        }, cancellationToken).ConfigureAwait(false);

        return Results.Ok(await StudySessionDto.FromEntryAsync(entry, facts, cancellationToken).ConfigureAwait(false));
    }

    private static async Task<IResult> GetSessionAsync(
        string sessionId,
        StudySessionRegistry registry,
        IStatisticsManager statistics,
        IStudyDayService studyDay,
        IFlashcardFactService facts,
        ILoggerService logger,
        CancellationToken cancellationToken)
    {
        await SweepAsync(registry, statistics, studyDay, logger).ConfigureAwait(false);
        var entry = registry.Get(sessionId, DateTimeOffset.UtcNow);
        if (entry is null)
            return UnknownSession(sessionId);

        // Reads take the gate too because a grade during the walk would fault the read.
        return await entry
            .MutateAsync(async () => Results.Ok(await StudySessionDto.FromEntryAsync(entry, facts, cancellationToken).ConfigureAwait(false)), cancellationToken)
            .ConfigureAwait(false);
    }

    /// <summary>The card id is required because grading the queue head would apply a grade to a card the reader never saw.</summary>
    private static async Task<IResult> GradeAsync(
        string sessionId,
        GradeCardDto body,
        StudySessionRegistry registry,
        IFlashcardFactService facts,
        CancellationToken cancellationToken)
    {
        if (!FlashcardWire.TryParseGrade(body.Grade, out var grade))
            return Results.BadRequest(new ErrorDto("invalid_grade", $"Unknown grade '{body.Grade}'."));

        if (string.IsNullOrWhiteSpace(body.CardId))
            return Results.BadRequest(new ErrorDto("card_required", "A grade must name the card it applies to."));
        if (body.Revision is null or < 0)
            return MissingRevision();

        var entry = registry.Get(sessionId, DateTimeOffset.UtcNow);
        if (entry is null)
            return UnknownSession(sessionId);

        return await entry.MutateAsync(async () =>
        {
            if (body.Revision != entry.Revision)
                return await StaleAsync(entry, facts, cancellationToken).ConfigureAwait(false);

            var current = entry.Session.Current;

            // An empty queue is a normal answer when a grade races an unmount.
            if (current is null)
                return Results.Ok(await StudySessionDto.FromEntryAsync(entry, facts, cancellationToken).ConfigureAwait(false));

            if (!string.Equals(current.Card.Id, body.CardId, StringComparison.Ordinal))
                return await StaleAsync(entry, facts, cancellationToken).ConfigureAwait(false);

            // Uses no request token because a cancel between commit and advance would keep a forgotten grade.
            var counted = await entry.Session.GradeAsync(grade, CancellationToken.None).ConfigureAwait(false);
            if (counted)
                entry.RecordGrade();
            entry.AdvanceRevision(counted ? body.Grade.ToLowerInvariant() : null);
            return Results.Ok(await StudySessionDto.FromEntryAsync(entry, facts, cancellationToken).ConfigureAwait(false));
        }, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<IResult> UndoAsync(
        string sessionId,
        UndoGradeDto body,
        StudySessionRegistry registry,
        IFlashcardFactService facts,
        CancellationToken cancellationToken)
    {
        var entry = registry.Get(sessionId, DateTimeOffset.UtcNow);
        if (entry is null)
            return UnknownSession(sessionId);

        if (body.Revision is null or < 0)
            return MissingRevision();

        return await entry.MutateAsync(async () =>
        {
            if (body.Revision != entry.Revision)
                return await StaleAsync(entry, facts, cancellationToken).ConfigureAwait(false);

            // Uncancellable because stopping between the two steps would strand the session.
            if (await entry.Session.UndoAsync(CancellationToken.None).ConfigureAwait(false))
                entry.RecordUndo();
            entry.AdvanceRevision();

            return Results.Ok(await StudySessionDto.FromEntryAsync(entry, facts, cancellationToken).ConfigureAwait(false));
        }, cancellationToken).ConfigureAwait(false);
    }

    private static IResult MissingRevision() =>
        Results.BadRequest(new ErrorDto("revision_required", "A study action must name the session revision."));

    private static async Task<IResult> StaleAsync(
        StudySessionEntry entry, IFlashcardFactService facts, CancellationToken cancellationToken) =>
        Results.Json(
            await StudySessionDto.FromEntryAsync(entry, facts, cancellationToken).ConfigureAwait(false),
            statusCode: StatusCodes.Status409Conflict);

    private static async Task<IResult> DropAsync(
        string sessionId,
        DropCardDto body,
        StudySessionRegistry registry,
        IFlashcardFactService facts,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(body.CardId))
            return Results.BadRequest(new ErrorDto("card_required", "A drop must name the card it applies to."));

        var entry = registry.Get(sessionId, DateTimeOffset.UtcNow);
        if (entry is null)
            return UnknownSession(sessionId);

        return await entry.MutateAsync(async () =>
        {
            entry.Session.Drop(body.CardId);
            entry.AdvanceRevision();
            return Results.Ok(await StudySessionDto.FromEntryAsync(entry, facts, cancellationToken).ConfigureAwait(false));
        }, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Ending an ended session returns 204 because the client sends this on unmount and cannot know whether an earlier attempt went through.</summary>
    private static async Task<IResult> EndAsync(
        string sessionId,
        StudySessionRegistry registry,
        IStatisticsManager statistics,
        IStudyDayService studyDay,
        ILoggerService logger)
    {
        var entry = registry.Remove(sessionId);
        if (entry is null)
            return Results.NoContent();

        await EndEntryAsync(entry, DateTimeOffset.UtcNow, statistics, studyDay, logger).ConfigureAwait(false);
        return Results.NoContent();
    }

    /// <summary>Cancellation applies only to the gate wait because a recording cannot be retried.</summary>
    internal static Task EndEntryAsync(
        StudySessionEntry entry,
        DateTimeOffset endedAt,
        IStatisticsManager statistics,
        IStudyDayService studyDay,
        ILoggerService logger,
        CancellationToken cancellationToken = default) =>
        entry.MutateAsync(
            () => RecordActivityAsync(entry, endedAt, statistics, studyDay, logger),
            cancellationToken);

    /// <remarks>A closed browser tab gets no chance to record so the sweep records it dated to the last request.</remarks>
    private static async Task SweepAsync(
        StudySessionRegistry registry,
        IStatisticsManager statistics,
        IStudyDayService studyDay,
        ILoggerService logger)
    {
        foreach (var entry in registry.TakeExpired(DateTimeOffset.UtcNow))
            await EndEntryAsync(entry, entry.LastTouched, statistics, studyDay, logger).ConfigureAwait(false);
    }

    private static Task RecordActivityAsync(
        StudySessionEntry entry,
        DateTimeOffset endedAt,
        IStatisticsManager statistics,
        IStudyDayService studyDay,
        ILoggerService logger) =>
        StatisticsRecorder.RecordFlashcardActivityAsync(
            statistics,
            logger,
            studyDay,
            entry.Session.DeckId,
            entry.DeckName,
            FlashcardWire.SessionMode(entry.Session.Mode),
            entry.Graded,
            // Rounds away from zero to match the desktop.
            (int)Math.Round((endedAt - entry.StartedAt).TotalMinutes, MidpointRounding.AwayFromZero),
            endedAt);

    /// <summary>A session that is gone returns 404 so the client can offer to start a fresh one instead of retrying forever.</summary>
    private static IResult UnknownSession(string sessionId) =>
        Results.NotFound(new ErrorDto("unknown_session", $"No study session '{sessionId}'."));
}
