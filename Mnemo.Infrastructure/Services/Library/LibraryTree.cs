using System.Text;
using Mnemo.Core.Models.Library;

namespace Mnemo.Infrastructure.Services.Library;

public static class LibraryTree
{
    public static string NameKey(string name) => name.Trim().Normalize(NormalizationForm.FormC);

    public static bool SameName(string? a, string? b) =>
        string.Equals(NameKey(a ?? string.Empty), NameKey(b ?? string.Empty), StringComparison.OrdinalIgnoreCase);

    // Null and empty candidate ids mean the root and never loop.
    public static bool IsSelfOrDescendant(
        IReadOnlyDictionary<string, string?> parentById,
        string folderId,
        string? candidateId)
    {
        if (string.IsNullOrEmpty(candidateId))
            return false;

        var seen = new HashSet<string>(StringComparer.Ordinal);
        var current = candidateId;
        while (!string.IsNullOrEmpty(current) && seen.Add(current))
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
    /// Empty at the root or for an unknown folder.
    /// </summary>
    public static string BuildPath(
        IReadOnlyDictionary<string, LibraryFolder> folders,
        string? folderId,
        string separator = " / ")
    {
        var names = new List<string>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var current = folderId;
        while (!string.IsNullOrEmpty(current) && seen.Add(current))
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
