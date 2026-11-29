using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Host.Contracts;

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
public sealed record FolderDto(string Id, string Name, string? ParentId, int Order)
{
    public static FolderDto FromModel(FlashcardFolder model)
        => new(model.Id, model.Name, model.ParentId, model.Order);
}

/// <summary>A null preset falls back to the shared Standard preset.</summary>
public sealed record CreateDeckDto(string Name, string? FolderId, string? PresetId);

/// <summary>A full replace because JSON cannot tell an absent field from an explicit null.</summary>
public sealed record UpdateDeckDto(string Name, string? Description, IReadOnlyList<string>? Tags, string? Icon);

/// <summary>Re-homes a deck into a folder (null = library root) at a given position.</summary>
public sealed record MoveDeckDto(string? FolderId, int SortOrder);

/// <summary>Day is a DateOnly with no time or zone. It must not gain one on the wire.</summary>
public sealed record RetentionTrendPointDto(string Day, int? RetentionPercent, int ReviewsCount)
{
    public static RetentionTrendPointDto FromModel(FlashcardRetentionTrendPoint model)
        => new(model.Day.ToString("yyyy-MM-dd"), model.RetentionPercent, model.ReviewsCount);
}
