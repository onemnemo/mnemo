using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Host.Contracts;

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
public sealed record CardTypeFieldDto(string Id, string Name, string? Hint)
{
    public static CardTypeFieldDto FromModel(FlashcardField model) => new(model.Id, model.Name, model.Hint);

    public FlashcardField ToModel() => new(Id?.Trim() ?? string.Empty, Name?.Trim() ?? string.Empty, Input.Blank(Hint));
}

public sealed record CardTypeLayoutDto(string Id, string Name, string Front, string Back, string? Requires)
{
    public static CardTypeLayoutDto FromModel(FlashcardLayout model) =>
        new(model.Id, model.Name, model.Front, model.Back, model.Requires);

    public FlashcardLayout ToModel() => new(
        Id?.Trim() ?? string.Empty,
        Name?.Trim() ?? string.Empty,
        Front ?? string.Empty,
        Back ?? string.Empty,
        Input.Blank(Requires));
}

/// <summary>IsBuiltIn and the generator are never taken from a client.</summary>
public sealed record CardTypeDto(
    string Id,
    string Name,
    bool IsBuiltIn,
    IReadOnlyList<CardTypeFieldDto> Fields,
    string SortFieldId,
    IReadOnlyList<CardTypeLayoutDto> Layouts,
    string? Generator,
    string? GenerateFrom,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt)
{
    public static CardTypeDto FromModel(FlashcardCardType model) => new(
        model.Id,
        model.Name,
        model.IsBuiltIn,
        model.Fields.Select(CardTypeFieldDto.FromModel).ToList(),
        model.SortFieldId,
        model.Layouts.Select(CardTypeLayoutDto.FromModel).ToList(),
        model.Generator,
        model.GenerateFrom,
        model.CreatedAt,
        model.UpdatedAt);
}

/// <summary>A full replace because JSON cannot tell an absent list from an empty one.</summary>
public sealed record SaveCardTypeDto(
    string? Id,
    string Name,
    IReadOnlyList<CardTypeFieldDto>? Fields,
    string? SortFieldId,
    IReadOnlyList<CardTypeLayoutDto>? Layouts);

public sealed record CardTypeSummaryDto(CardTypeDto Type, int FactCount);

public sealed record CardTypePreflightDto(int RemovedCardCount, int AffectedFactCount)
{
    public static CardTypePreflightDto FromModel(FlashcardCardTypePreflight model) =>
        new(model.RemovedCardCount, model.AffectedFactCount);
}

/// <summary>Keyed by field rather than card side. A reversed card then shows the same pictures.</summary>
public sealed record FactMediaDto(string FieldId, IReadOnlyList<CardAttachmentDto> Attachments);

public sealed record FactDto(
    string Id,
    string DeckId,
    string TypeId,
    IReadOnlyDictionary<string, string> Values,
    IReadOnlyList<FactMediaDto> Media,
    IReadOnlyList<string> Tags,
    bool IsFlagged,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    IReadOnlyDictionary<string, string>? SyncConflicts = null)
{
    public static FactDto FromModel(FlashcardFact model, IReadOnlyDictionary<string, string>? syncConflicts = null) => new(
        model.Id,
        model.DeckId,
        model.TypeId,
        model.Values.ToDictionary(pair => pair.Key, pair => pair.Value, StringComparer.Ordinal),
        model.Media
            .Select(pair => new FactMediaDto(pair.Key, pair.Value.Select(CardAttachmentDto.FromModel).ToList()))
            .ToList(),
        model.Tags,
        model.IsFlagged,
        model.CreatedAt,
        model.UpdatedAt,
        syncConflicts is { Count: > 0 } ? syncConflicts : null);
}

public sealed record FactMediaInputDto(string FieldId, IReadOnlyList<CardAttachmentInputDto>? Attachments);

/// <summary>The server decides which cards the fact makes.</summary>
public sealed record SaveFactDto(
    string? Id,
    string DeckId,
    string TypeId,
    IReadOnlyDictionary<string, string>? Values,
    IReadOnlyList<FactMediaInputDto>? Media,
    IReadOnlyList<string>? Tags);

/// <summary>The client renders the deltas rather than diffing the list.</summary>
public sealed record FactSavedDto(
    FactDto Fact,
    IReadOnlyList<CardDto> Cards,
    int Added,
    int Removed)
{
    public static FactSavedDto FromModel(FlashcardFactSaved model) => new(
        FactDto.FromModel(model.Fact),
        model.Cards.Select(CardDto.FromModel).ToList(),
        model.Added,
        model.Removed);
}

public sealed record FactIdsDto(IReadOnlyList<string>? FactIds);
