using Mnemo.Core.Models;
using Mnemo.Host.Transfer;

namespace Mnemo.Host.Notes;

public static class NoteExportScope
{
    // A child page lives inside its parent so it is always exported with it.
    public static IReadOnlyList<string> Expand(
        IReadOnlyList<NoteSummary> notes,
        IReadOnlyList<NoteFolder> folders,
        IEnumerable<string> noteIds,
        IEnumerable<string> folderIds)
    {
        var subtree = FolderSubtree.Of(folders, f => f.FolderId, f => f.ParentId, folderIds);
        var known = notes.Select(n => n.NoteId).ToHashSet(StringComparer.Ordinal);
        var picked = noteIds.Where(known.Contains)
            .Concat(notes.Where(n => n.FolderId is { } folder && subtree.Contains(folder)).Select(n => n.NoteId));

        var childPages = notes
            .Where(n => !string.IsNullOrWhiteSpace(n.ParentNoteId))
            .ToLookup(n => n.ParentNoteId!, StringComparer.Ordinal);
        var result = new List<string>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var pendingNotes = new Stack<string>(picked.Reverse());
        while (pendingNotes.Count > 0)
        {
            var id = pendingNotes.Pop();
            if (!seen.Add(id))
                continue;
            result.Add(id);
            foreach (var child in childPages[id])
                pendingNotes.Push(child.NoteId);
        }

        return result;
    }
}
