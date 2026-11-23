using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Host.Contracts;

/// <summary>
/// Deck listing entry served by <c>GET /api/decks</c>. Flattens the domain
/// header/summary split into one API shape. Hand-mirrored in
/// <c>mnemo-web/src/api/types.ts</c>; the C# side is authoritative.
/// </summary>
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
    /// <summary>Reviews behind <see cref="RetentionPercent"/>; zero means it has no basis yet.</summary>
    int RetentionSampleSize,
    DateTimeOffset? LastStudied,
    string? Icon,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    // Filled by the deck list only.
    DeckCoverDto? Cover = null)
{
    public static DeckSummaryDto FromModel(FlashcardDeckSummary model, FlashcardDeckCover? cover = null)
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
            model.Header.UpdatedAt,
            cover is null ? null : DeckCoverDto.FromModel(cover));
}
