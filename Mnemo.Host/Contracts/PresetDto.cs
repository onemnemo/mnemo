using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Host.Contracts;

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
/// <remarks>DeckCount is counted per preset and decides whether a preset may be deleted.</remarks>
public sealed record PresetDto(
    string Id,
    string Name,
    int NewPerDay,
    int MaxReviewsPerDay,
    string Algorithm,
    double DesiredRetention,
    IReadOnlyList<int> LearningSteps,
    bool ShuffleOrder,
    bool BuryRelated,
    string AutoReveal,
    int NextDayStartsAtHour,
    int LeechThreshold,
    string LeechAction,
    int DeckCount,
    bool IsStandard,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    // Null when the preset uses the published FSRS defaults.
    IReadOnlyList<double>? Weights = null)
{
    public static PresetDto FromModel(FlashcardPreset model, int deckCount)
        => new(
            model.Id,
            model.Name,
            model.NewPerDay,
            model.MaxReviewsPerDay,
            FlashcardWire.SchedulingAlgorithm(model.Algorithm),
            model.DesiredRetention,
            model.LearningSteps,
            model.ShuffleOrder,
            model.BuryRelated,
            FlashcardWire.AutoReveal(model.AutoReveal),
            model.DayStartHour,
            model.LeechLapses,
            FlashcardWire.LeechAction(model.LeechAction),
            deckCount,
            string.Equals(model.Id, FlashcardPreset.StandardPresetId, StringComparison.Ordinal),
            model.CreatedAt,
            model.UpdatedAt,
            model.Weights);
}

/// <remarks>Fields left out keep the stored value on update and take the Standard defaults on create.</remarks>
public sealed record SavePresetDto(
    string Name,
    int NewPerDay,
    int MaxReviewsPerDay,
    double DesiredRetention,
    IReadOnlyList<int> LearningSteps,
    bool ShuffleOrder,
    bool BuryRelated,
    string AutoReveal,
    // Optional so an older client keeps the stored hour instead of reading it as midnight.
    int? NextDayStartsAtHour = null,
    int? LeechThreshold = null,
    string? LeechAction = null);

public sealed record AssignPresetDto(string PresetId);
