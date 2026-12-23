using System.Text.Json.Serialization;
using Mnemo.Core.Models;

namespace Mnemo.Host.Contracts;

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
public sealed record NoteSummaryDto(
    string Id,
    string Sid,
    long Ver,
    string Title,
    string? FolderId,
    string? ParentNoteId,
    int Order,
    bool IsFavorite,
    DateTime CreatedAt,
    DateTime ModifiedAt,
    string? Emoji,
    string? Cover,
    string? CoverCrop,
    IReadOnlyList<string> Tags,
    bool IsEmpty,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? DatabaseId = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? PageDatabaseId = null)
{
    public static NoteSummaryDto FromSummary(NoteSummary model) => new(
        model.NoteId,
        model.Sid,
        model.Ver,
        model.Title,
        model.FolderId,
        model.ParentNoteId,
        model.Order,
        model.IsFavorite,
        DtoTime.AsUtc(model.CreatedAt),
        DtoTime.AsUtc(model.ModifiedAt),
        model.Emoji,
        model.Cover,
        model.CoverCrop,
        model.Tags,
        model.IsEmpty);
}

/// <summary>A null Blocks means the note predates the block editor so the reader falls back to Content.</summary>
public sealed record NoteDto(
    string Id,
    string Sid,
    long Ver,
    string Title,
    string? FolderId,
    string? ParentNoteId,
    int Order,
    bool IsFavorite,
    DateTime CreatedAt,
    DateTime ModifiedAt,
    string Content,
    IReadOnlyList<Block>? Blocks,
    string? Emoji,
    string? Cover,
    string? CoverCrop,
    IReadOnlyList<string> Tags,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? DatabaseId = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? PageDatabaseId = null)
{
    public static NoteDto FromModel(Note model) => new(
        model.NoteId,
        model.Sid,
        model.Ver,
        model.Title,
        model.FolderId,
        model.ParentNoteId,
        model.Order,
        model.IsFavorite,
        DtoTime.AsUtc(model.CreatedAt),
        DtoTime.AsUtc(model.ModifiedAt),
        model.Content,
        model.Blocks,
        model.Emoji,
        model.Cover,
        model.CoverCrop,
        model.Tags);
}

/// <summary>The trash entry that brings a note back, or null when it has none of its own to restore.</summary>
public sealed record NoteTrashEntryDto(string? EntryId);

/// <summary>Its position is assigned by the server.</summary>
public sealed record CreateNoteDto(string? Title, string? FolderId, string? ParentNoteId);

/// <summary>A null title keeps the source's.</summary>
public sealed record DuplicateNoteDto(string? Title);

/// <summary>
/// Content is written only by the versioned commit.
/// A null Tags keeps the stored tags.
/// A full replace since JSON cannot tell an absent field from an explicit null.
/// </summary>
public sealed record UpdateNoteMetadataDto(
    string Title,
    string? FolderId,
    string? ParentNoteId,
    int Order,
    bool IsFavorite,
    string? Emoji,
    string? Cover,
    string? CoverCrop,
    IReadOnlyList<string>? Tags);

/// <summary>A new title for one note. It replaces the title and touches nothing else.</summary>
public sealed record RenameNoteDto(string? Title);

public sealed record EditNoteTagsDto(IReadOnlyList<string>? Add, IReadOnlyList<string>? Remove);

public sealed record RenameNoteTagDto(string From, string To);

public sealed record RemoveTagDto(string Tag);

public sealed record NoteTagPlaceDto(string NoteId, int Index, string Tag);

public sealed record NoteTagPlacesDto(IReadOnlyList<NoteTagPlaceDto> Places);

public sealed record NoteIdsDto(IReadOnlyList<string> NoteIds);

/// <summary>
/// The write applies only while the note is still on BaseVer.
/// A replayed RequestId is the write that already went through.
/// </summary>
public sealed record CommitNoteContentDto(
    long BaseVer,
    string RequestId,
    IReadOnlyList<Block> Blocks);

/// <summary>Replaces Removed top-level blocks from index From. Count and SidHash describe the top-level blocks afterwards.</summary>
public sealed record CommitNoteChangeDto(
    long BaseVer,
    string RequestId,
    int From,
    int Removed,
    int Count,
    uint SidHash,
    IReadOnlyList<Block> Blocks);

public sealed record NoteCommitResultDto(string Outcome, long Ver);

public sealed record NoteFolderDto(string Id, string Name, string? ParentId, int Order)
{
    public static NoteFolderDto FromModel(NoteFolder model)
        => new(model.FolderId, model.Name, model.ParentId, model.Order);
}


/// <summary>Parallel arrays keep a 4,000 block note to a few tens of kilobytes.</summary>
public sealed record NoteBlockHeightsDto(IReadOnlyList<string> Sids, IReadOnlyList<long> Hashes, IReadOnlyList<double> Heights);

public sealed record PutNoteBlockHeightsDto(
    int Profile,
    int Width,
    IReadOnlyList<string>? Sids,
    IReadOnlyList<long>? Hashes,
    IReadOnlyList<double>? Heights);
