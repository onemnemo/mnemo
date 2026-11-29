using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Host.Contracts;

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
public sealed record DeckSummaryDto(
    string Id,
    string? FolderId,
    string Name,
    string? Description,
    IReadOnlyList<string> Tags,
    string PresetId,
    int SortOrder,
    int TotalCards,
    int ActiveCards,
    int SuspendedCards,
    DueCountsDto DueCounts,
    int RetentionPercent,
    /// <summary>Reviews behind <see cref="RetentionPercent"/>. Zero means it has no basis yet.</summary>
    int RetentionSampleSize,
    DateTimeOffset? LastStudied,
    string? Icon,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt)
{
    public static DeckSummaryDto FromModel(FlashcardDeckSummary model)
        => new(
            model.Header.Id,
            model.Header.FolderId,
            model.Header.Name,
            model.Header.Description,
            model.Header.Tags,
            model.Header.PresetId,
            model.Header.SortOrder,
            model.TotalCards,
            model.ActiveCards,
            model.SuspendedCards,
            DueCountsDto.FromModel(model.DueCounts),
            model.RetentionPercent,
            model.RetentionSampleSize,
            model.Header.LastStudied,
            model.Header.Icon,
            model.Header.CreatedAt,
            model.Header.UpdatedAt);
}
