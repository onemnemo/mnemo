using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;

namespace Mnemo.Core.Services;

/// <summary>A tag as one note had it, with its spelling and its position in the list.</summary>
public sealed record NoteTagPlace(string NoteId, int Index, string Tag);

public enum NoteCommitOutcome
{
    Applied,

    /// <summary>A retry after a lost acknowledgement is never a conflict.</summary>
    AlreadyApplied,

    /// <summary>Rebase on the returned version rather than retry as-is.</summary>
    Stale,

    NotFound,

    /// <summary>The change does not fit the stored blocks. Nothing was written and the whole note has to be sent.</summary>
    Mismatch,
}

/// <summary>
/// Replaces <paramref name="Removed"/> top-level blocks from index <paramref name="From"/> with <paramref
/// name="Blocks"/>. Count and SidHash describe the top-level blocks after the change. A client whose blocks differ
/// from the stored ones is refused.
/// </summary>
public sealed record NoteContentChange(int From, int Removed, int Count, uint SidHash, IReadOnlyList<Block> Blocks);

public readonly record struct NoteCommitResult(NoteCommitOutcome Outcome, long Ver)
{
    public bool IsSuccess => Outcome is NoteCommitOutcome.Applied or NoteCommitOutcome.AlreadyApplied;
}

/// <summary>A metadata write changes only the fields named here. A rename and a keystroke can apply in either order.</summary>
public sealed record NoteMetadata(
    string Title,
    string? FolderId,
    string? ParentNoteId,
    int Order,
    bool IsFavorite,
    string? Emoji,
    string? Cover,
    string? CoverCrop,
    IReadOnlyList<string>? Tags,
    string FolderPath)
{
    public static NoteMetadata FromNote(Note note)
    {
        ArgumentNullException.ThrowIfNull(note);
        return new NoteMetadata(
            note.Title,
            note.FolderId,
            note.ParentNoteId,
            note.Order,
            note.IsFavorite,
            note.Emoji,
            note.Cover,
            note.CoverCrop,
            note.Tags is null ? [] : [.. note.Tags],
            note.FolderPath);
    }

    /// <summary>Null tags keep the stored ones.</summary>
    public void ApplyTo(Note note)
    {
        ArgumentNullException.ThrowIfNull(note);
        note.Title = Title;
        note.FolderId = FolderId;
        note.ParentNoteId = ParentNoteId;
        note.Order = Order;
        note.IsFavorite = IsFavorite;
        note.Emoji = Emoji;
        note.Cover = Cover;
        note.CoverCrop = CoverCrop;
        if (Tags is not null)
            note.Tags = [.. Tags];
        note.FolderPath = FolderPath;
    }
}

/// <summary>Each write reads the stored note inside its own transaction so it cannot revert a commit made in the meantime.</summary>
public interface INoteCommitStore
{
    /// <summary>
    /// Raised after a write to a note, a folder or the note trash commits. A handler that throws is logged.
    /// </summary>
    event EventHandler<NoteChange>? Changed;

    Task InitializeAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// Reads a whole note. Do not read its key in the storage provider because a note can keep its blocks in rows of
    /// their own. A missing note is a failure without an exception. A note that cannot be read is a failure with one.
    /// </summary>
    Task<Result<Note?>> LoadAsync(string noteId, CancellationToken cancellationToken = default);

    /// <remarks>Only the blocks move. requestId makes a replay idempotent.</remarks>
    Task<NoteCommitResult> CommitAsync(string noteId, IReadOnlyList<Block>? blocks, long baseVer, string requestId, CancellationToken cancellationToken = default);

    /// <summary>The same write as CommitAsync for an editor that sends only the blocks it changed.</summary>
    Task<NoteCommitResult> CommitChangeAsync(string noteId, NoteContentChange change, long baseVer, string requestId, CancellationToken cancellationToken = default);

    /// <summary>Does not advance the version. Otherwise every open editor's next save would conflict.</summary>
    Task<NoteCommitResult> UpdateMetadataAsync(string noteId, NoteMetadata metadata, CancellationToken cancellationToken = default);

    Task<NoteCommitResult> RenameAsync(string noteId, string title, CancellationToken cancellationToken = default);

    Task<NoteCommitResult> EditTagsAsync(string noteId, IReadOnlyList<string> add, IReadOnlyList<string> remove, CancellationToken cancellationToken = default);

    /// <summary>If the new name already exists the old tag is dropped. The existing one keeps its place.</summary>
    Task<NoteCommitResult> RenameTagAsync(string noteId, string from, string to, CancellationToken cancellationToken = default);

    /// <summary>
    /// Renames a tag on every note that has it in one transaction. The edit times stay because the notes themselves
    /// did not change. Notes the trash holds are skipped. Returns the ids it changed.
    /// </summary>
    Task<IReadOnlyList<string>> RenameTagEverywhereAsync(string from, string to, CancellationToken cancellationToken = default);

    /// <summary>
    /// Removes a tag from every note that has it in one transaction and keeps the edit times. Returns where the tag
    /// was on each note so <see cref="RestoreTagAsync"/> can put it back.
    /// </summary>
    Task<IReadOnlyList<NoteTagPlace>> RemoveTagEverywhereAsync(string tag, CancellationToken cancellationToken = default);

    /// <summary>
    /// Puts each tag back at its place in one transaction and keeps the edit times. A note that is gone, held or
    /// already has the tag is skipped. Returns the ids it changed.
    /// </summary>
    Task<IReadOnlyList<string>> RestoreTagAsync(IReadOnlyList<NoteTagPlace> places, CancellationToken cancellationToken = default);

    /// <summary>Unlike CommitAsync this does not check the version.</summary>
    Task<NoteCommitResult> PutAsync(Note note, CancellationToken cancellationToken = default);

    /// <summary>
    /// <see cref="PutAsync"/> that writes only while the stored note is still at <paramref name="expectedVer"/>. 0
    /// means it must not exist yet. Otherwise nothing is written and the outcome is <see
    /// cref="NoteCommitOutcome.Stale"/>.
    /// </summary>
    /// <param name="unchanged">
    /// Gets the stored note inside the write transaction and returns false to refuse the write. The version only
    /// counts body edits. A rename, move or tag edit does not advance it. The tag edits on every note do not change
    /// the modified time either. A caller that must not overwrite those has to compare the note here.
    /// </param>
    Task<NoteCommitResult> PutIfUnchangedAsync(Note note, long expectedVer, Func<Note, bool>? unchanged = null, CancellationToken cancellationToken = default);

    Task<bool> DeleteAsync(string noteId, CancellationToken cancellationToken = default);
}
