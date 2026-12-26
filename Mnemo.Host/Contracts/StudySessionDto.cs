using Mnemo.Core.Models.Flashcards;
using Mnemo.Host.Flashcards;

namespace Mnemo.Host.Contracts;

/// <summary>
/// Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.
/// Completed counts cards that left the queue for good so the four do not sum to Total mid session.
/// A card graded back into a learning step is in neither group until it graduates.
/// </summary>
public sealed record StudyProgressDto(int New, int Learning, int Due, int Completed, int Total)
{
    public static StudyProgressDto FromModel(FlashcardSessionProgress model)
        => new(model.New, model.Learning, model.Due, model.Completed, model.Total);
}

/// <summary>Recomputed on every response.</summary>
public sealed record StudyIntervalsDto(string Again, string Hard, string Good, string Easy)
{
    public static StudyIntervalsDto FromSession(Mnemo.Core.Services.IFlashcardSession session)
        => new(
            session.DescribeInterval(FlashcardReviewGrade.Again),
            session.DescribeInterval(FlashcardReviewGrade.Hard),
            session.DescribeInterval(FlashcardReviewGrade.Good),
            session.DescribeInterval(FlashcardReviewGrade.Easy));
}

/// <summary>Every endpoint returns all of it so the client never merges partial updates.</summary>
/// <remarks>
/// Empty sessions set StartedEmpty and IsFinished. Only an empty Review means all caught up.
/// Current is the card as captured when the session started. An edit mid-session does not change it so the client re-reads the card and overlays it.
/// </remarks>
public sealed record StudySessionDto(
    string SessionId,
    long Revision,
    string DeckId,
    string DeckName,
    string Mode,
    string Scope,
    bool WritesSchedule,
    string AutoReveal,
    bool StartedEmpty,
    bool IsFinished,
    bool CanUndo,
    int Graded,
    string? LastGrade,
    CardDto? Current,
    StudyProgressDto Progress,
    StudyIntervalsDto? Intervals)
{
    public static async Task<StudySessionDto> FromEntryAsync(
        StudySessionEntry entry, Mnemo.Core.Services.IFlashcardFactService facts, CancellationToken cancellationToken)
    {
        var dto = FromEntry(entry);
        if (entry.Session.Current is not { } current || dto.Current is null)
            return dto;

        var payload = await new OcclusionPayloadReader(facts).ReadAsync(current.Card, cancellationToken).ConfigureAwait(false);
        return payload is null ? dto : dto with { Current = dto.Current with { Occlusion = payload } };
    }

    private static StudySessionDto FromEntry(StudySessionEntry entry)
    {
        var session = entry.Session;
        var current = session.Current;
        return new StudySessionDto(
            entry.Id,
            entry.Revision,
            session.DeckId,
            entry.DeckName,
            FlashcardWire.SessionMode(session.Mode),
            FlashcardWire.SessionScope(entry.Scope),
            session.WritesSchedule,
            FlashcardWire.AutoReveal(entry.AutoReveal),
            entry.StartedEmpty,
            session.IsFinished,
            session.CanUndo,
            entry.Graded,
            entry.LastGrade,
            current is null ? null : CardDto.FromModel(current.Card),
            StudyProgressDto.FromModel(session.Progress),
            current is null ? null : StudyIntervalsDto.FromSession(session));
    }
}

/// <summary>Scope applies to Cram only. AheadDays applies to Review only and counts days from tomorrow.</summary>
public sealed record StartStudySessionDto(string DeckId, string Mode, string? Scope, int? AheadDays = null);

/// <summary>The next turn can show the same card after a learning step.</summary>
public sealed record GradeCardDto(string CardId, string Grade, long? Revision);

/// <summary>An undo applies to the turn that exposed it.</summary>
public sealed record UndoGradeDto(long? Revision);

public sealed record DropCardDto(string CardId);
