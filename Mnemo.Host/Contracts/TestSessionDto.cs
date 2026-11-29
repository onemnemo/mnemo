using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Host.Contracts;

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
/// <remarks>Test keeps no FSRS state. StartedAt is stamped here so elapsed time uses the host clock.</remarks>
public sealed record TestQueueDto(
    string DeckId,
    string DeckName,
    DateTimeOffset StartedAt,
    IReadOnlyList<CardDto> Cards);

/// <summary>The queue is rebuilt from the deck and filtered to these so a card suspended or deleted since the first run does not come back.</summary>
public sealed record RetakeTestQueueDto(IReadOnlyList<string> CardIds);

/// <summary>The score is derived on the server so the formula stays in one place.</summary>
public sealed record RecordTestAttemptDto(DateTimeOffset StartedAt, int GotIt, int Close, int Missed);

/// <summary>Trend is oldest first and includes the attempt just recorded. A line needs at least two points.</summary>
public sealed record TestResultDto(
    double ScorePct,
    double? DeltaVsPrevious,
    bool HasBest,
    double BestScorePct,
    IReadOnlyList<double> Trend);

/// <summary>Abandoning a test halfway records the effort but no score.</summary>
public sealed record RecordTestActivityDto(DateTimeOffset StartedAt, int CardsTested);

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
public sealed record TestAttemptDto(
    string Id,
    string DeckId,
    DateTimeOffset StartedAt,
    DateTimeOffset CompletedAt,
    int CardsTested,
    int GotItCount,
    int CloseCount,
    int MissedCount,
    double ScorePct)
{
    public static TestAttemptDto FromModel(FlashcardTestAttempt model) => new(
        model.Id,
        model.DeckId,
        model.StartedAt,
        model.CompletedAt,
        model.CardsTested,
        model.GotItCount,
        model.CloseCount,
        model.MissedCount,
        model.ScorePct);
}

/// <summary>A null DeltaVsPrevious means there is no earlier attempt. That is not the same as a delta of zero.</summary>
public sealed record TestSummaryDto(
    bool HasAttempts,
    double LatestScorePct,
    double? PreviousScorePct,
    double BestScorePct,
    double? DeltaVsPrevious,
    int AttemptCount,
    TestAttemptDto? Latest)
{
    public static TestSummaryDto FromModel(FlashcardTestSummary model) => new(
        model.HasAttempts,
        model.LatestScorePct,
        model.PreviousScorePct,
        model.BestScorePct,
        model.DeltaVsPrevious,
        model.AttemptCount,
        model.Latest is null ? null : TestAttemptDto.FromModel(model.Latest));
}
