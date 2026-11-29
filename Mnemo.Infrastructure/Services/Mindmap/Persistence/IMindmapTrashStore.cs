using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Models.Trash;

namespace Mnemo.Infrastructure.Services.Mindmap.Persistence;

/// <summary>Every method commits on the store's writer so captures and saves never interleave.</summary>
public interface IMindmapTrashStore
{
    /// <summary>Null when the map is not live.</summary>
    Task<TrashSnapshot?> PrepareMapAsync(string mapId, CancellationToken cancellationToken = default);

    Task<TrashSnapshot?> CaptureMapAsync(string mapId, string entryId, CancellationToken cancellationToken = default);

    /// <summary>Roots the map when its folder is gone.</summary>
    Task<TrashRestore> RestoreMapAsync(string entryId, CancellationToken cancellationToken = default);

    /// <summary>Also queues the files the map owned.</summary>
    Task PurgeMapAsync(string entryId, CancellationToken cancellationToken = default);

    Task<bool> MapHoldsAsync(string entryId, CancellationToken cancellationToken = default);

    /// <summary>Only entries that hold maps and nothing else.</summary>
    Task<IReadOnlyCollection<string>> HeldMapEntryIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>Clears the marks without emitting restore copy.</summary>
    Task ReleaseMapsAsync(IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken = default);

    /// <summary>Includes held maps. The library listing does not.</summary>
    Task<IReadOnlyList<string>> ListAllOwnedIdsAsync(CancellationToken cancellationToken = default);

    Task<MindmapDocument?> LoadAllOwnedAsync(string id, CancellationToken cancellationToken = default);

    /// <summary>The library never lists held maps and writers must not reuse their ids.</summary>
    Task<IReadOnlySet<string>> HeldMapIdsAsync(CancellationToken cancellationToken = default);

    Task<IReadOnlySet<string>> HeldFolderIdsAsync(CancellationToken cancellationToken = default);
}
