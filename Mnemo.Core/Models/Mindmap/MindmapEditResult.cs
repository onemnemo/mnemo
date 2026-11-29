using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models.Mindmap;

public enum MindmapEditErrorCode
{
    RevConflict,

    NotFound,

    WouldCycle,

    BadContentType,

    InvalidOperation,
}

/// <summary>Batches are transactional and apply all or nothing.</summary>
public sealed record MindmapEditError
{
    public required MindmapEditErrorCode Code { get; init; }

    public required string Message { get; init; }

    public int? FailedOpIndex { get; init; }

    public IReadOnlyList<string>? ContendedIds { get; init; }

    public IReadOnlyList<string>? Suggestions { get; init; }
}

/// <summary>On failure Error is set and nothing was persisted.</summary>
/// <remarks>Fold Redo only into the document at BaseRevision. Replay Undo only at Revision.</remarks>
public sealed record MindmapEditResult
{
    public required bool Success { get; init; }

    /// <summary>Unchanged on failure.</summary>
    public long Revision { get; init; }

    /// <summary>A stale batch that does not contend is rebased. This can differ from the revision the caller sent.</summary>
    public long BaseRevision { get; init; }

    public IReadOnlyDictionary<string, string> CreatedIds { get; init; } =
        new Dictionary<string, string>();

    public int DeletedCount { get; init; }

    /// <summary>Null on failure and when the write changed nothing.</summary>
    public MindmapRestoreDelta? Undo { get; init; }

    public MindmapRestoreDelta? Redo { get; init; }

    /// <summary>A delta cannot be folded without this order.</summary>
    public MindmapDocumentOrder? Order { get; init; }

    public MindmapEditError? Error { get; init; }

    public static MindmapEditResult Failure(MindmapEditError error, long revision) =>
        new() { Success = false, Revision = revision, BaseRevision = revision, Error = error };
}
