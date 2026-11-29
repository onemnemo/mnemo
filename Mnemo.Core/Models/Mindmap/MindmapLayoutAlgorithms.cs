namespace Mnemo.Core.Models.Mindmap;

/// <summary>Layout ids are strings because the registry is open. Unknown ids fall back to Balanced at layout time.</summary>
public static class MindmapLayoutAlgorithms
{
    public const string Balanced = "balanced";

    public const string TreeRight = "treeRight";

    public const string TreeDown = "treeDown";

    public const string Radial = "radial";

    public const string Timeline = "timeline";

    /// <summary>No auto-layout. Every node behaves as pinned.</summary>
    public const string Free = "free";

    /// <summary>In switcher order.</summary>
    public static readonly string[] BuiltIn = { Balanced, TreeRight, TreeDown, Radial, Timeline, Free };
}
