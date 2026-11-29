namespace Mnemo.Core.Models.Mindmap;

/// <summary>Free elements use Free. Its negative Depth skips template depth rules and branch coloring.</summary>
public readonly record struct StyleContext
{
    public StyleContext(int depth, int branchIndex, bool isRoot)
    {
        Depth = depth;
        BranchIndex = branchIndex;
        IsRoot = isRoot;
    }

    public int Depth { get; }

    /// <summary>Zero-based index of the depth-1 ancestor branch. Negative means none.</summary>
    public int BranchIndex { get; }

    public bool IsRoot { get; }

    public static StyleContext Free => new(-1, -1, false);

    public static StyleContext Root => new(0, -1, true);
}

/// <summary>Color members are theme token strings the UI maps to brushes. Never null and never raw hex.</summary>
public sealed record ResolvedStyle
{
    public required string Fill { get; init; }

    public required string Stroke { get; init; }

    public required string TextColor { get; init; }

    public required FontScale FontScale { get; init; }

    public required NodeShape NodeShape { get; init; }

    public string? Icon { get; init; }

    /// <summary>Null when branch coloring is off. Edges reuse it.</summary>
    public string? BranchColor { get; init; }
}
