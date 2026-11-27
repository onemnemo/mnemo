using Mnemo.Core.Enums;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Library;

namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

/// <summary>
/// The folder walks every package payload shares: what a folder export carries, and the order an
/// import has to write folders in. Works on any folder shape through id and parent selectors.
/// </summary>
internal static class PackageFolderTree
{
    /// <summary>
    /// Every folder under <paramref name="roots"/>, the roots included and empty folders too. Ids that
    /// name no folder are ignored, and a parent loop is walked once.
    /// </summary>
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

    /// <summary>
    /// True for a profile wide backup, which carries every payload and so the whole folder tree. A
    /// backup of one module, such as a whole deck collection, takes only the folders it needs.
    /// </summary>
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

    /// <summary>
    /// The id of the live folder under <paramref name="parentId"/> that carries the same name, by the
    /// library's name rule. An import joins that folder instead of making a second one.
    /// </summary>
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

    /// <summary>
    /// The folders an export needs: the subtree under <paramref name="roots"/>, plus the full ancestor
    /// chain of every item folder that sits outside that subtree. A folder in the library that holds
    /// none of it stays out of the package.
    /// </summary>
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

    /// <summary>
    /// Works out how a package's folders land in the shared tree, without writing anything. Each
    /// handler maps its own folder type in and writes the rows it gets back.
    /// <para>
    /// A folder the trash holds gets a fresh id. A folder whose id is already live stays where it is,
    /// except that KeepBoth into a destination folder files a copy under it when the live one lies
    /// outside the destination. A top-level folder of the package goes under the destination, or to the
    /// top when its parent is not live or closes a loop. A folder that matches a live sibling by name
    /// joins it instead of being written.
    /// </para>
    /// </summary>
    /// <param name="packageFolders">The package's folders in any order.</param>
    /// <param name="live">The folders the library has now, by id, parent and name.</param>
    /// <param name="heldIds">Ids the trash holds, which the library refuses a write under.</param>
    /// <param name="target">The destination folder, or null for the top.</param>
    /// <param name="newId">Makes a fresh folder id.</param>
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

    /// <summary>
    /// The package's folders with every parent ahead of its children. A folder is a root when its
    /// parent is not in the package, or when its parent chain loops back on itself, which only a
    /// damaged package can hold; the loop is broken at the folder where it was found.
    /// </summary>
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

            // Climb to the first ancestor already placed or outside the package, then place the chain
            // top down. Meeting a folder twice on one climb is a loop.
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
