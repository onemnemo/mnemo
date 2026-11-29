namespace Mnemo.Infrastructure.Services.Library;

/// <summary>Lower values are used first when folders merge and sort within a parent.</summary>
internal enum LibraryFolderSource
{
    Notes = 0,
    Decks = 1,
    Maps = 2,
}

internal sealed record OldFolder(
    string Id,
    string? ParentId,
    string Name,
    int SortOrder,
    LibraryFolderSource Source,
    string? TrashId,
    DateTimeOffset? CreatedAt,
    DateTimeOffset? UpdatedAt);

internal sealed record PlannedFolder(
    string Id,
    string? ParentId,
    string Name,
    int SortOrder,
    string? TrashId,
    DateTimeOffset? CreatedAt,
    DateTimeOffset? UpdatedAt);

// Remap maps each old folder id per module to its new id when that changed.
internal sealed record LibraryFolderPlan(
    IReadOnlyList<PlannedFolder> Folders,
    IReadOnlyDictionary<(LibraryFolderSource Source, string OldId), string> Remap,
    int Merged,
    int CyclesCut);

// It never touches the database so tests can run it directly.
internal static class LibraryFolderPlanner
{
    // Parent ids are read within the module they came from.
    public static LibraryFolderPlan Plan(IReadOnlyList<OldFolder> input, Func<string>? newId = null)
    {
        newId ??= () => Guid.NewGuid().ToString();
        var used = new HashSet<string>(StringComparer.Ordinal);
        var all = new List<Node>();
        var bySource = new Dictionary<(LibraryFolderSource, string), Node>();
        foreach (var folder in input.OrderBy(f => f.Source))
        {
            var node = new Node(folder);
            if (!used.Add(node.Id))
            {
                var fresh = newId();
                while (!used.Add(fresh))
                    fresh = newId();
                node.FinalId = fresh;
            }

            all.Add(node);
            bySource.TryAdd((folder.Source, folder.Id), node);
        }

        foreach (var node in all)
        {
            node.Parent = node.ParentKey is not null && bySource.TryGetValue((node.Source, node.ParentKey), out var parent)
                && !ReferenceEquals(parent, node)
                    ? parent
                    : null;
        }

        var cycles = CutCycles(all);
        var merged = Merge(all);

        var planned = new List<PlannedFolder>();
        foreach (var siblings in all.Where(n => n.MergedInto is null).GroupBy(n => n.Parent))
        {
            var order = 0;
            foreach (var node in siblings
                .OrderBy(n => n.Source)
                .ThenBy(n => n.SortOrder)
                .ThenBy(n => n.Name, StringComparer.Ordinal)
                .ThenBy(n => n.FinalId, StringComparer.Ordinal))
            {
                planned.Add(new PlannedFolder(
                    node.FinalId, node.Parent?.FinalId, node.Name, order++, node.TrashId, node.CreatedAt, node.UpdatedAt));
            }
        }

        var remap = new Dictionary<(LibraryFolderSource, string), string>();
        foreach (var node in all)
        {
            var final = node.MergedInto?.FinalId ?? node.FinalId;
            if (!string.Equals(final, node.Id, StringComparison.Ordinal))
                remap[(node.Source, node.Id)] = final;
        }

        return new LibraryFolderPlan(planned, remap, merged, cycles);
    }

    /// <summary>Moves the lowest id in each parent loop to the root so every folder stays reachable.</summary>
    private static int CutCycles(List<Node> nodes)
    {
        var cut = 0;
        var state = new Dictionary<Node, int>();
        foreach (var start in nodes)
        {
            if (state.ContainsKey(start))
                continue;

            var path = new List<Node>();
            var onPath = new Dictionary<Node, int>();
            var current = start;
            while (current is not null && !state.ContainsKey(current))
            {
                state[current] = 1;
                onPath[current] = path.Count;
                path.Add(current);
                current = current.Parent;
            }

            if (current is not null && onPath.TryGetValue(current, out var at))
            {
                path.Skip(at).MinBy(n => n.FinalId, StringComparer.Ordinal)!.Parent = null;
                cut++;
            }

            foreach (var node in path)
                state[node] = 2;
        }

        return cut;
    }

    /// <summary>
    /// A name one module already holds twice under a parent is left alone. Works from the root down.
    /// </summary>
    private static int Merge(List<Node> nodes)
    {
        var merged = 0;
        var queue = new Queue<Node?>();
        queue.Enqueue(null);

        while (queue.Count > 0)
        {
            var parent = queue.Dequeue();
            var children = nodes.Where(n => n.MergedInto is null && ReferenceEquals(n.Parent, parent)).ToList();

            foreach (var group in children
                .Where(n => n.TrashId is null)
                .GroupBy(n => LibraryTree.NameKey(n.Name), StringComparer.OrdinalIgnoreCase))
            {
                var members = group.ToList();
                if (members.Count < 2 || members.GroupBy(m => m.Source).Any(g => g.Count() > 1))
                    continue;

                var winner = members.OrderBy(m => m.Source).First();
                foreach (var loser in members.Where(m => m != winner))
                {
                    loser.MergedInto = winner;
                    merged++;
                    foreach (var node in nodes.Where(n => ReferenceEquals(n.Parent, loser)))
                        node.Parent = winner;
                }
            }

            foreach (var child in children.Where(c => c.MergedInto is null))
                queue.Enqueue(child);
        }

        return merged;
    }

    private sealed class Node(OldFolder folder)
    {
        public string Id { get; } = folder.Id;
        public string FinalId { get; set; } = folder.Id;
        public string? ParentKey { get; } = folder.ParentId;
        public Node? Parent { get; set; }
        public string Name { get; } = folder.Name;
        public int SortOrder { get; } = folder.SortOrder;
        public LibraryFolderSource Source { get; } = folder.Source;
        public string? TrashId { get; } = folder.TrashId;
        public DateTimeOffset? CreatedAt { get; } = folder.CreatedAt;
        public DateTimeOffset? UpdatedAt { get; } = folder.UpdatedAt;
        public Node? MergedInto { get; set; }
    }
}
