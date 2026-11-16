using Mnemo.Core.Models.Library;

namespace Mnemo.Infrastructure.Services.Library;

/// <summary>Rules every folder move shares, whichever module asks.</summary>
public static class LibraryTree
{
    /// <summary>
    /// Depth ceiling for a walk up the tree. Nesting is unbounded by design, so this is not a rule
    /// about how deep a tree may be. It stops a walk that a corrupt parent chain would run forever.
    /// </summary>
    public const int MaxWalkDepth = 512;

    /// <summary>The comparison key for a folder name: trimmed and composed. Compare keys ignoring case.</summary>
    public static string NameKey(string name) => LibraryFolderPlanner.NameKey(name);

    /// <summary>True when two folder names are the same folder name: trimmed, composed, ignoring case.</summary>
    public static bool SameName(string? a, string? b) =>
        string.Equals(NameKey(a ?? string.Empty), NameKey(b ?? string.Empty), StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// True when <paramref name="candidateId"/> is <paramref name="folderId"/> itself or sits
    /// underneath it, the two ways moving a folder there would close a loop.
    /// </summary>
    /// <param name="parentById">Each folder id mapped to its parent id, or null at the root.</param>
    /// <param name="folderId">The folder being moved.</param>
    /// <param name="candidateId">The proposed parent. Null and empty mean the root and never loop.</param>
    public static bool IsSelfOrDescendant(
        IReadOnlyDictionary<string, string?> parentById,
        string folderId,
        string? candidateId)
    {
        if (string.IsNullOrEmpty(candidateId))
            return false;

        var seen = new HashSet<string>(StringComparer.Ordinal);
        var current = candidateId;
        while (!string.IsNullOrEmpty(current) && seen.Add(current) && seen.Count <= MaxWalkDepth)
        {
            if (string.Equals(current, folderId, StringComparison.Ordinal))
                return true;
            if (!parentById.TryGetValue(current, out var parent))
                break;
            current = parent;
        }

        return false;
    }

    /// <summary>
    /// The names of a folder's ancestors from the root down to the folder itself, joined with
    /// <paramref name="separator"/>. Empty at the root or for an unknown folder.
    /// </summary>
    public static string BuildPath(
        IReadOnlyDictionary<string, LibraryFolder> folders,
        string? folderId,
        string separator = " / ")
    {
        var names = new List<string>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var current = folderId;
        while (!string.IsNullOrEmpty(current) && seen.Add(current) && names.Count < MaxWalkDepth)
        {
            if (!folders.TryGetValue(current, out var folder))
                break;
            names.Add(folder.Name);
            current = folder.ParentId;
        }

        names.Reverse();
        return string.Join(separator, names);
    }
}
