using Mnemo.Core.Enums;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Library;

namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

internal static class PackageFolderTree
{
    /// A parent loop is walked once.
    public static HashSet<string> Subtree<T>(
        IReadOnlyList<T> all,
        Func<T, string> idOf,
        Func<T, string?> parentOf,
        IEnumerable<string> roots)
    {
        var children = all
            .Where(f => !string.IsNullOrWhiteSpace(parentOf(f)))
            .ToLookup(f => parentOf(f)!, StringComparer.Ordinal);
        var known = new HashSet<string>(all.Select(idOf), StringComparer.Ordinal);

        var subtree = new HashSet<string>(StringComparer.Ordinal);
        var pending = new Stack<string>(roots.Where(known.Contains));
        while (pending.Count > 0)
        {
            var id = pending.Pop();
            if (!subtree.Add(id))
                continue;
            foreach (var child in children[id])
                pending.Push(idOf(child));
        }

        return subtree;
    }

    public static bool KeepsWholeTree(MnemoPackageExportOptions options)
    {
        if (!MnemoPackageKinds.IsBackup(options.Kind))
            return false;
        if (options.PayloadTypes is not { Count: > 0 } types)
            return true;
        return types.Count(t => ModulePayloads.Contains(t)) > 1;
    }

    private static readonly HashSet<string> ModulePayloads =
        new(["notes", "flashcards", "mindmaps"], StringComparer.OrdinalIgnoreCase);

    /// An import joins that folder instead of making a second one.
    public static string? FindSameName<T>(
        IEnumerable<T> live,
        Func<T, string> idOf,
        Func<T, string?> parentOf,
        Func<T, string> nameOf,
        string? parentId,
        string name)
    {
        var parent = string.IsNullOrWhiteSpace(parentId) ? null : parentId;
        foreach (var folder in live)
        {
            var folderParent = string.IsNullOrWhiteSpace(parentOf(folder)) ? null : parentOf(folder);
            if (string.Equals(folderParent, parent, StringComparison.Ordinal)
                && LibraryTree.SameName(nameOf(folder), name))
                return idOf(folder);
        }

        return null;
    }

    public static HashSet<string> Needed<T>(
        IReadOnlyList<T> all,
        Func<T, string> idOf,
        Func<T, string?> parentOf,
        IEnumerable<string> roots,
        IEnumerable<string?> itemFolderIds)
    {
        var keep = Subtree(all, idOf, parentOf, roots);
        var byId = new Dictionary<string, T>(StringComparer.Ordinal);
        foreach (var folder in all)
            byId.TryAdd(idOf(folder), folder);

        var inSubtree = new HashSet<string>(keep, StringComparer.Ordinal);
        foreach (var start in itemFolderIds)
        {
            if (string.IsNullOrWhiteSpace(start) || inSubtree.Contains(start))
                continue;
            var current = start;
            while (!string.IsNullOrWhiteSpace(current) && byId.TryGetValue(current, out var folder) && keep.Add(current))
                current = parentOf(folder);
        }

        return keep;
    }

    public static FolderImportPlan<T> PlanImport<T>(
        IReadOnlyList<T> packageFolders,
        Func<T, string> idOf,
        Func<T, string?> parentOf,
        Func<T, string> nameOf,
        IReadOnlyList<LiveFolder> live,
        IReadOnlySet<string> heldIds,
        string? target,
        ImportConflictPolicy policy,
        Func<string> newId)
    {
        var existingIds = new HashSet<string>(live.Select(f => f.Id), StringComparer.Ordinal);
        var targetSubtree = target is null
            ? new HashSet<string>(StringComparer.Ordinal)
            : Subtree(live, f => f.Id, f => f.ParentId, [target]);
        var packageIds = new HashSet<string>(packageFolders.Select(idOf), StringComparer.Ordinal);

        var idMap = new Dictionary<string, string>(StringComparer.Ordinal);
        var rows = new List<PlannedFolder<T>>();
        var rootedAtTop = new List<T>();
        foreach (var (folder, isRoot) in ParentFirst(packageFolders, idOf, parentOf))
        {
            var packageId = idOf(folder);
            var id = packageId;
            if (heldIds.Contains(id))
            {
                id = newId();
            }
            else if (existingIds.Contains(id))
            {
                if (policy != ImportConflictPolicy.KeepBoth || target is null || targetSubtree.Contains(id))
                {
                    idMap[packageId] = id;
                    continue;
                }

                id = newId();
            }

            var parentId = parentOf(folder);
            if (isRoot)
            {
                if (target is not null)
                {
                    parentId = target;
                }
                else if (string.IsNullOrWhiteSpace(parentId))
                {
                    parentId = null;
                }
                else if (packageIds.Contains(parentId) || !existingIds.Contains(parentId))
                {
                    parentId = null;
                    rootedAtTop.Add(folder);
                }
            }
            else if (!string.IsNullOrWhiteSpace(parentId) && idMap.TryGetValue(parentId, out var remappedParent))
            {
                parentId = remappedParent;
            }

            var sameName = FindSameName(live, f => f.Id, f => f.ParentId, f => f.Name, parentId, nameOf(folder));
            if (sameName is not null)
            {
                idMap[packageId] = sameName;
                continue;
            }

            idMap[packageId] = id;
            existingIds.Add(id);
            rows.Add(new PlannedFolder<T>(folder, id, parentId));
        }

        return new FolderImportPlan<T>(rows, idMap, rootedAtTop);
    }

    /// A loop in the parent chain can only come from a damaged package and is broken where found.
    public static List<(T Folder, bool IsRoot)> ParentFirst<T>(
        IReadOnlyList<T> folders,
        Func<T, string> idOf,
        Func<T, string?> parentOf)
    {
        var byId = new Dictionary<string, T>(StringComparer.Ordinal);
        foreach (var folder in folders)
            byId.TryAdd(idOf(folder), folder);

        var ordered = new List<(T, bool)>(byId.Count);
        var placed = new HashSet<string>(StringComparer.Ordinal);
        foreach (var folder in byId.Values)
        {
            if (placed.Contains(idOf(folder)))
                continue;

            // Meeting a folder twice on one climb is a loop.
            var chain = new List<T>();
            var onChain = new HashSet<string>(StringComparer.Ordinal);
            var current = folder;
            var brokenLoop = false;
            while (true)
            {
                chain.Add(current);
                onChain.Add(idOf(current));
                var parentId = parentOf(current);
                if (string.IsNullOrWhiteSpace(parentId)
                    || placed.Contains(parentId)
                    || !byId.TryGetValue(parentId, out var parent))
                    break;
                if (onChain.Contains(parentId))
                {
                    brokenLoop = true;
                    break;
                }
                current = parent;
            }

            for (var i = chain.Count - 1; i >= 0; i--)
            {
                var item = chain[i];
                var parentId = parentOf(item);
                var inPackage = !string.IsNullOrWhiteSpace(parentId) && byId.ContainsKey(parentId);
                ordered.Add((item, i == chain.Count - 1 && (brokenLoop || !inPackage)));
                placed.Add(idOf(item));
            }
        }

        return ordered;
    }
}
