namespace Mnemo.Core.Models.Flashcards;

/// <summary>A card's scheduling fields at one moment.</summary>
public sealed record FlashcardScheduleImage(
    FlashcardFsrsState State,
    DateTimeOffset DueDate,
    double? Stability,
    double? Difficulty,
    int Reps,
    int Lapses,
    int LearningStepIndex,
    DateTimeOffset? LastReviewedAt,
    DateTimeOffset? BuriedUntil)
{
    public static FlashcardScheduleImage Of(FlashcardSchedule schedule) => new(
        schedule.FsrsState,
        schedule.DueDate,
        schedule.Stability,
        schedule.Difficulty,
        schedule.Reps,
        schedule.Lapses,
        schedule.LearningStepIndex,
        schedule.LastReviewedAt,
        schedule.BuriedUntil);
}

/// <summary>A reset or a due date set by hand, kept apart from the review log.</summary>
public sealed record FlashcardReviewEvent(
    long Id,
    string CardId,
    string DeckId,
    string SessionId,
    FlashcardReviewEventKind Kind,
    DateTimeOffset At,
    FlashcardScheduleImage Before,
    FlashcardScheduleImage After,
    // Null until the repository stamps it.
    string? Uid = null,
    // The settings row a due date was computed under.
    string? ParamsId = null,
    string? TzId = null,
    int? TzOffsetMinutes = null)
{
    /// <summary>Sentinel id for an event that has not yet been assigned an autoincrement id.</summary>
    public const long Unassigned = 0;

    /// <summary>What every batch's session id starts with.</summary>
    public const string SessionPrefix = "manual-";

    /// <summary>A fresh session id for one batch.</summary>
    public static string NewSessionId() => SessionPrefix + Guid.NewGuid().ToString("N");
}
