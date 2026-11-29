using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Library;

namespace Mnemo.Host.Notes;

internal static class NoteTree
{
    public static int NextNoteOrder(IEnumerable<NoteSummary> notes, string? folderId)
        => notes.Where(n => SameFolder(n.FolderId, folderId)).Select(n => n.Order).DefaultIfEmpty(-1).Max() + 1;

    public static int NextFolderOrder(IEnumerable<NoteFolder> folders, string? parentId)
        => folders.Where(f => SameFolder(f.ParentId, parentId)).Select(f => f.Order).DefaultIfEmpty(-1).Max() + 1;

    // Either case would detach the folder from the root.
    public static bool IsSelfOrDescendant(IReadOnlyCollection<NoteFolder> folders, string folderId, string? candidateId) =>
        LibraryTree.IsSelfOrDescendant(
            folders.ToDictionary(f => f.FolderId, f => f.ParentId, StringComparer.Ordinal),
            folderId,
            candidateId);

    // Null and empty both mean the root since a client may send either.
    private static bool SameFolder(string? left, string? right)
        => string.Equals(
            string.IsNullOrEmpty(left) ? null : left,
            string.IsNullOrEmpty(right) ? null : right,
            StringComparison.Ordinal);
}
