using System.Text.Json;
using System.Text.Json.Serialization;
using Mnemo.Core.Models.Mindmap;

namespace Mnemo.Host.Contracts;

// Documents and elements go over the wire as storage records.

/// <summary>Seeding from an outline is not here. The SPA sends add ops instead so there is one wire grammar for making nodes.</summary>
public sealed record CreateMindmapDto(
    string? Title,
    string? LayoutAlgorithm,
    string? TemplateId,
    string? FolderId);

public sealed record RenameMindmapDto(string Title);

public sealed record DuplicateMindmapDto(string? Title);

public sealed record MoveMindmapDto(string? FolderId);

public sealed record FavoriteMindmapDto(bool IsFavorite);

public sealed record ApplyMindmapOpsDto(long ExpectedRevision, JsonElement Ops);

public sealed record RestoreMindmapDto(long ExpectedRevision, MindmapRestoreDelta Delta);

/// <summary>Sizes come from the client because only it knows rendered sizes.</summary>
public sealed record ArrangeMindmapDto(
    long ExpectedRevision,
    string? Algorithm,
    IReadOnlyDictionary<string, double[]>? Sizes,
    bool DryRun = false);

/// <summary>Zero is written even though the serializer drops defaults.</summary>
public sealed record ArrangeCountDto(
    long Revision,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.Never)] int Moves);

/// <summary>The deltas apply only at BaseRevision and are null when nothing changed.</summary>
public sealed record MindmapOpsResultDto(
    long Revision,
    long BaseRevision,
    IReadOnlyDictionary<string, string> CreatedIds,
    int DeletedCount,
    MindmapRestoreDelta? Undo,
    MindmapRestoreDelta? Redo,
    MindmapDocumentOrderDto? Order);

public sealed record MindmapDocumentOrderDto(
    IReadOnlyList<string> Elements,
    IReadOnlyList<string> Edges);

/// <summary>The client already holds both delta directions. Only the revision and order come back.</summary>
public sealed record MindmapRestoreResultDto(long Revision, long BaseRevision, MindmapDocumentOrderDto? Order);

/// <summary>Code is one of the codes the ops endpoint returns.</summary>
public sealed record MindmapEditErrorDto(
    string Code,
    string Message,
    long Revision,
    int? FailedOpIndex,
    IReadOnlyList<string>? ContendedIds,
    IReadOnlyList<string>? Suggestions);

public sealed record MindmapFindResultDto(long Revision, IReadOnlyList<MindmapFindHitDto> Hits);

public sealed record MindmapFindHitDto(string ElementId, string Text, string Path);

/// <summary>Built in and saved templates are told apart by BuiltInIds because a template has no source flag.</summary>
public sealed record MindmapTemplatesDto(
    string DefaultId,
    IReadOnlyList<StyleTemplate> Templates,
    IReadOnlyList<string> BuiltInIds);

/// <summary>Zero means nothing was styled. There is no template to make.</summary>
public sealed record MindmapCaptureInfoDto(int AvailableLevels);

public sealed record MindmapCaptureTemplateDto(string RootId, string Name, int Levels);

/// <summary>There is no pixel size because reading it would need an image decoder in the host.</summary>
public sealed record MindmapAssetDto(string AssetId, long SizeBytes);
