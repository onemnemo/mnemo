using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Mindmap;

namespace Mnemo.Core.Services;

/// <remarks>Each committing method holds the per-map write gate.</remarks>
public interface IMindmapService
{
    Task<Result<MindmapDocument>> CreateAsync(
        string title,
        IReadOnlyList<MindmapNodeSpec>? outline = null,
        string? layoutAlgorithm = null,
        string? templateId = null,
        string? folderId = null,
        CancellationToken cancellationToken = default);

    Task<Result<MindmapDocument>> GetAsync(string id, CancellationToken cancellationToken = default);

    /// <summary>An empty or whitespace query returns no hits and is not a failure.</summary>
    Task<Result<MindmapFindResult>> FindInMapAsync(string mapId, string query, int limit, CancellationToken cancellationToken = default);

    Task<Result<IReadOnlyList<MindmapDocumentSummary>>> ListAsync(CancellationToken cancellationToken = default);

    /// <summary>Null means nothing live matches and is not a failure.</summary>
    Task<Result<MindmapIdentity?>> ResolveAsync(string sidOrId, CancellationToken cancellationToken = default);

    /// <summary>Takes the per-map write gate so a delete cannot race a batch.</summary>
    Task<Result> DeleteAsync(string id, CancellationToken cancellationToken = default);

    Task<Result<MindmapEditResult>> RenameAsync(string id, string title, CancellationToken cancellationToken = default);

    Task<Result<MindmapDocument>> DuplicateAsync(string id, string newTitle, CancellationToken cancellationToken = default);

    /// <summary>A stale revision without contention is rebased.</summary>
    /// <remarks>Genuine contention returns <see cref="MindmapEditErrorCode.RevConflict"/>.</remarks>
    Task<Result<MindmapEditResult>> ApplyAsync(
        string mapId,
        long expectedRevision,
        IReadOnlyList<MindmapEditOp> ops,
        CancellationToken cancellationToken = default);

    /// <remarks>The revision must match exactly. Replaying over a moved document reverts changes silently.</remarks>
    Task<Result<MindmapEditResult>> RestoreAsync(
        string mapId,
        long expectedRevision,
        MindmapRestoreDelta delta,
        CancellationToken cancellationToken = default);

    /// <summary>The revision only moves forward. A package from a newer build is refused.</summary>
    Task<Result<MindmapEditResult>> ReplaceAsync(
        MindmapDocument document,
        CancellationToken cancellationToken = default);

    Task<Result<IReadOnlyList<MindmapLibraryEntry>>> GetLibraryAsync(CancellationToken cancellationToken = default);

    Task<Result<IReadOnlyList<MindmapFolder>>> GetFoldersAsync(CancellationToken cancellationToken = default);

    Task<Result> SaveFolderAsync(MindmapFolder folder, CancellationToken cancellationToken = default);

    Task<Result> MoveToFolderAsync(string mapId, string? folderId, CancellationToken cancellationToken = default);

    Task<Result> SetFavoriteAsync(string mapId, bool isFavorite, CancellationToken cancellationToken = default);

    /// <summary>Raised on the committing thread. Handlers must marshal to the UI thread. A throwing handler is swallowed.</summary>
    event EventHandler<MindmapChangedEventArgs>? Changed;
}
