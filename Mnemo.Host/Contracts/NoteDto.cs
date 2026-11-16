using Mnemo.Core.Models;

namespace Mnemo.Host.Contracts;

/// <summary>
/// A note without its body, for the sidebar and lists. Hand-mirrored in
/// <c>mnemo-web/src/api/types.ts</c>; the C# side is authoritative.
/// </summary>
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
    IReadOnlyList<string> Tags)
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
        model.Tags);
}

/// <summary>
/// A note with its body. <c>Blocks</c> is the stored block list, not a reshaping of it:
/// <c>Block</c> carries its own converter, so what a client reads here is byte-for-byte
/// what the editor persisted, and the same JSON the desktop app loads.
/// <para>
/// Null <c>Blocks</c> means the note predates the block editor and only has
/// <c>Content</c>; the reader is responsible for the fallback, exactly as the desktop
/// app is, rather than the server inventing a block that was never saved.
/// </para>
/// </summary>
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
    IReadOnlyList<string> Tags)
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

/// <summary>
/// Note create body. Every field is optional: a new note is empty and untitled until
/// the editor says otherwise, and its position is the server's to assign.
/// </summary>
public sealed record CreateNoteDto(string? Title, string? FolderId, string? ParentNoteId);

/// <summary>
/// Full replace of a note's editable metadata: deliberately every field a client may
/// set, and deliberately nothing else. There is no content or block field here and no
/// content write endpoint anywhere: the versioned commit contract is the only way a
/// body is ever written, and a general update shape would quietly become a second one.
/// <para>
/// Tags are the one exception: null keeps the stored tags, so a client holding a stale
/// summary cannot overwrite them. Send a list only to replace them.
/// </para>
/// <para>
/// A replace rather than a patch for the same reason deck updates are: in JSON an
/// absent field and an explicit null read the same, so a patch shape could never move
/// a note back to the root or unlink it from its parent page.
/// </para>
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

/// <summary>Tags to add to and remove from one note, applied against the stored tags.</summary>
public sealed record EditNoteTagsDto(IReadOnlyList<string>? Add, IReadOnlyList<string>? Remove);

/// <summary>Renames one tag on one note in place.</summary>
public sealed record RenameNoteTagDto(string From, string To);

/// <summary>
/// A complete replacement body for a note, and the only shape that writes note content.
/// <para>
/// <c>BaseVer</c> is the version the client edited. The write applies only if the note is still on
/// it, so two clients editing the same note cannot silently overwrite each other; the second one
/// is told it is stale and rebases instead. <c>RequestId</c> makes a retry safe: replaying the same
/// id after a lost response is recognised as the write that already landed rather than rejected as
/// a conflict.
/// </para>
/// <para>
/// A whole snapshot rather than a delta because storage holds one JSON value per note; a delta
/// protocol would need a second persistence format to be worth anything.
/// </para>
/// </summary>
public sealed record CommitNoteContentDto(
    long BaseVer,
    string RequestId,
    IReadOnlyList<Block> Blocks);

/// <summary>The outcome of a content commit. <c>Ver</c> is the note's version after the call.</summary>
public sealed record NoteCommitResultDto(string Outcome, long Ver);

/// <summary>A folder in the notes tree.</summary>
public sealed record NoteFolderDto(string Id, string Name, string? ParentId, int Order)
{
    public static NoteFolderDto FromModel(NoteFolder model)
        => new(model.FolderId, model.Name, model.ParentId, model.Order);
}

/// <summary>Note folder create/update body. The id comes from the route on update.</summary>
public sealed record SaveNoteFolderDto(string Name, string? ParentId, int Order);
