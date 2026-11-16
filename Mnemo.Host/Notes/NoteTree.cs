using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Library;

namespace Mnemo.Host.Notes;

/// <summary>
/// Placement rules for the notes tree: where a new item goes and which reparents would
/// close a loop. Shared by the note and folder endpoints so both answer these the same way.
/// </summary>
internal static class NoteTree
{
    /// <summary>Appends after the last note in a folder.</summary>
    public static int NextNoteOrder(IEnumerable<NoteSummary> notes, string? folderId)
        => notes.Where(n => SameFolder(n.FolderId, folderId)).Select(n => n.Order).DefaultIfEmpty(-1).Max() + 1;

    /// <summary>Appends after the last folder under a parent.</summary>
    public static int NextFolderOrder(IEnumerable<NoteFolder> folders, string? parentId)
        => folders.Where(f => SameFolder(f.ParentId, parentId)).Select(f => f.Order).DefaultIfEmpty(-1).Max() + 1;

    /// <summary>
    /// True when <paramref name="candidateId"/> is <paramref name="folderId"/> itself or
    /// sits underneath it: the two ways moving a folder there would detach the subtree
    /// from the root into a loop.
    /// </summary>
    public static bool IsSelfOrDescendant(IReadOnlyCollection<NoteFolder> folders, string folderId, string? candidateId) =>
        LibraryTree.IsSelfOrDescendant(
            folders.ToDictionary(f => f.FolderId, f => f.ParentId, StringComparer.Ordinal),
            folderId,
            candidateId);

    /// <summary>Null and empty both mean the root, and a client may send either.</summary>
    private static bool SameFolder(string? left, string? right)
        => string.Equals(
            string.IsNullOrEmpty(left) ? null : left,
            string.IsNullOrEmpty(right) ? null : right,
            StringComparison.Ordinal);
}
