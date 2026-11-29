using Mnemo.Core.Models.Flashcards;
using Mnemo.Host.Flashcards;

namespace Mnemo.Host.Contracts;

/// <summary>The file path is never sent. A client could otherwise name any file through the asset route.</summary>
public sealed record CardAttachmentDto(
    string Id,
    string Side,
    string DisplayName,
    long SizeBytes,
    string? Caption,
    string? AssetId)
{
    public static CardAttachmentDto FromModel(FlashcardAttachment model)
        => new(
            model.Id,
            model.Side,
            model.DisplayName,
            model.SizeBytes,
            model.Caption,
            FlashcardAssetStore.AssetIdForPath(model.FilePath));
}

public sealed record CardAssetDto(string AssetId, string DisplayName, long SizeBytes);

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
/// <param name="Occlusion">How to draw an image occlusion card. Filled only for a single shown card. Null in lists.</param>
public sealed record CardDto(
    string Id,
    string DeckId,
    string Type,
    string Front,
    string Back,
    IReadOnlyList<string> Tags,
    string State,
    bool IsFlagged,
    IReadOnlyList<CardAttachmentDto> Attachments,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    OcclusionDto? Occlusion = null)
{
    public static CardDto FromModel(Flashcard model)
        => new(
            model.Id,
            model.DeckId,
            FlashcardWire.Type(model.Type),
            model.Front,
            model.Back,
            model.Tags,
            FlashcardWire.CardState(model.State),
            model.IsFlagged,
            model.Attachments.Select(CardAttachmentDto.FromModel).ToList(),
            model.CreatedAt,
            model.UpdatedAt);
}

/// <summary>
/// The card id is omitted because it is always the enclosing card's.
/// Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.
/// </summary>
public sealed record CardScheduleDto(
    DateTimeOffset DueDate,
    double? Stability,
    double? Difficulty,
    int Reps,
    int Lapses,
    string FsrsState,
    int LearningStepIndex,
    DateTimeOffset? LastReviewedAt)
{
    public static CardScheduleDto FromModel(FlashcardSchedule model)
        => new(
            model.DueDate,
            model.Stability,
            model.Difficulty,
            model.Reps,
            model.Lapses,
            FlashcardWire.FsrsState(model.FsrsState),
            model.LearningStepIndex,
            model.LastReviewedAt);
}

/// <summary>A card paired with its schedule. <c>IntroPosition</c> is its place in the deck's new queue and is null unless a session would draw it.</summary>
public sealed record CardViewDto(CardDto Card, CardScheduleDto Schedule, int? IntroPosition = null)
{
    public static CardViewDto FromModel(FlashcardView model)
        => new(CardDto.FromModel(model.Card), CardScheduleDto.FromModel(model.Schedule), model.IntroPosition);
}

/// <summary>Offset and Limit are the values the server used and not the raw request.</summary>
public sealed record CardPageDto(
    IReadOnlyList<CardViewDto> Items,
    int TotalCount,
    int Offset,
    int Limit)
{
    public static CardPageDto FromModel(FlashcardCardPage model)
        => new(model.Items.Select(CardViewDto.FromModel).ToList(), model.TotalCount, model.Offset, model.Limit);
}

/// <summary>An entry matching neither Id nor AssetId is dropped rather than failing the save.</summary>
public sealed record CardAttachmentInputDto(
    string? Id,
    string? AssetId,
    string Side,
    string? DisplayName,
    string? Caption);

/// <summary>Created active and unflagged. The server assigns the id and schedule.</summary>
public sealed record CreateCardDto(
    string Type,
    string Front,
    string Back,
    IReadOnlyList<string>? Tags,
    IReadOnlyList<CardAttachmentInputDto>? Attachments);

/// <summary>A full replace because JSON cannot tell an absent field from null. Suspended and flagged come from the stored card.</summary>
public sealed record UpdateCardDto(
    string Type,
    string Front,
    string Back,
    IReadOnlyList<string>? Tags,
    IReadOnlyList<CardAttachmentInputDto>? Attachments,
    string? DeckId);

public sealed record CardIdsDto(IReadOnlyList<string>? CardIds);

public sealed record MoveCardsDto(IReadOnlyList<string>? CardIds, string TargetDeckId);

public sealed record CardToggleDto(IReadOnlyList<string>? CardIds, bool Value);

public sealed record AddCardTagDto(IReadOnlyList<string>? CardIds, string Tag);
