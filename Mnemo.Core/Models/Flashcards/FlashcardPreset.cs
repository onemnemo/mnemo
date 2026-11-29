namespace Mnemo.Core.Models.Flashcards;

/// <summary>Editing a preset changes scheduling for every deck bound to it.</summary>
public sealed record FlashcardPreset(
    string Id,
    string Name,
    int NewPerDay,
    int MaxReviewsPerDay,
    FlashcardSchedulingAlgorithm Algorithm,
    double DesiredRetention,
    IReadOnlyList<int> LearningSteps,
    IReadOnlyList<int> RelearnSteps,
    bool ShuffleOrder,
    bool BuryRelated,
    FlashcardAutoReveal AutoReveal,
    IReadOnlyList<double>? Weights = null,
    DateTimeOffset CreatedAt = default,
    DateTimeOffset UpdatedAt = default,
    // Local hour. Late night study counts toward the day before.
    int NextDayStartsAtHour = FlashcardPreset.DefaultNextDayStartsAtHour,
    int LeechThreshold = FlashcardPreset.DefaultLeechThreshold,
    FlashcardLeechAction LeechAction = FlashcardLeechAction.Tag)
{
    public const string StandardPresetId = "preset-standard";

    public const int DefaultNextDayStartsAtHour = 4;

    /// <summary>Matches the lapse count Anki uses.</summary>
    public const int DefaultLeechThreshold = 8;

    /// <summary>Written as a literal so a deck exported to Anki keeps the tag.</summary>
    public const string LeechTag = "leech";

    public int DayStartHour => Math.Clamp(NextDayStartsAtHour, 0, 23);

    public int LeechLapses => Math.Clamp(LeechThreshold, 1, MaxLeechThreshold);

    /// <summary>High enough to mean never for a real card. Low enough for the repeat rule below to stay sane.</summary>
    public const int MaxLeechThreshold = 999;

    public static FlashcardPreset CreateStandard(DateTimeOffset now) => new(
        Id: StandardPresetId,
        Name: "Standard",
        NewPerDay: 20,
        MaxReviewsPerDay: 200,
        Algorithm: FlashcardSchedulingAlgorithm.Fsrs,
        DesiredRetention: 0.9,
        LearningSteps: new[] { 1, 10 },
        RelearnSteps: new[] { 10 },
        ShuffleOrder: false,
        BuryRelated: true,
        AutoReveal: FlashcardAutoReveal.Off,
        Weights: null,
        CreatedAt: now,
        UpdatedAt: now);
}
