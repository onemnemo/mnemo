using System;

namespace Mnemo.Core.Models.Mindmap;

/// <summary>What kind of document change a <see cref="MindmapChangedEventArgs"/> reports.</summary>
public enum MindmapChangeKind
{
    Created,

    Edited,

    Renamed,

    Deleted,
}

/// <summary>Raised after a mutation commits. An open editor mirrors edits made elsewhere.</summary>
public sealed class MindmapChangedEventArgs : EventArgs
{
    public required string MapId { get; init; }

    /// <summary>For a deleted document this is the last revision before deletion.</summary>
    public long Revision { get; init; }

    public MindmapChangeKind Kind { get; init; }

    /// <summary>Lets a change made outside the open editor be undone. Null for a delete.</summary>
    public MindmapEditResult? Change { get; init; }
}
