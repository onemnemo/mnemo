using Mnemo.Core.Services.Search;

namespace Mnemo.Host.Contracts;

public static class SearchWire
{
    public static string ResultType(SearchResultType value) => value switch
    {
        SearchResultType.Deck => "deck",
        SearchResultType.Flashcard => "flashcard",
        SearchResultType.Note => "note",
        SearchResultType.Mindmap => "mindmap",
        SearchResultType.Setting => "setting",
        SearchResultType.Navigation => "navigation",
        _ => "unknown",
    };
}

public sealed record SearchFlashcardMetadataDto(
    string? DeckId,
    string? DeckTitle,
    string? FrontText,
    string? BackText,
    IReadOnlyList<string> Tags)
{
    public static SearchFlashcardMetadataDto FromModel(FlashcardSearchMetadata model) =>
        new(model.DeckId, model.DeckTitle, model.FrontText, model.BackText, model.Tags);
}

/// <summary>The desktop's in-process payload is not sent.</summary>
public sealed record SearchResultItemDto(
    string Id,
    string Type,
    string ProviderId,
    string Title,
    string? Subtitle,
    string? Preview,
    string GroupName,
    string? GroupId,
    double Score,
    string? Href,
    SearchFlashcardMetadataDto? Flashcard,
    string? FolderId,
    string? DeckId,
    DateTime? ModifiedAt)
{
    public static SearchResultItemDto FromModel(SearchResultItem model) => new(
        model.Id,
        SearchWire.ResultType(model.Type),
        model.ProviderId,
        model.Title,
        model.Subtitle,
        model.Preview,
        model.GroupName,
        model.GroupId,
        model.Score,
        model.Href,
        model.Flashcard is { } metadata ? SearchFlashcardMetadataDto.FromModel(metadata) : null,
        model.FolderId,
        model.DeckId,
        model.ModifiedAt is { } modified ? DtoTime.AsUtc(modified) : null);
}

public sealed record SearchResultGroupDto(
    string GroupKey,
    string GroupDisplayName,
    int GroupOrder,
    string ResultType,
    IReadOnlyList<SearchResultItemDto> Items,
    int TotalMatched,
    bool HasMore)
{
    public static SearchResultGroupDto FromModel(SearchResultGroup model) => new(
        model.GroupKey,
        model.GroupDisplayName,
        model.GroupOrder,
        SearchWire.ResultType(model.ResultType),
        model.Items.Select(SearchResultItemDto.FromModel).ToList(),
        model.TotalMatched,
        model.HasMore);
}

public sealed record GlobalSearchResponseDto(IReadOnlyList<SearchResultGroupDto> Groups)
{
    public static readonly GlobalSearchResponseDto Empty = new([]);

    public static GlobalSearchResponseDto FromModel(GlobalSearchResponse model) => new(
        model.Groups.Select(SearchResultGroupDto.FromModel).ToList());
}
