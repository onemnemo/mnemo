using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Models.Trash;

namespace Mnemo.Infrastructure.Services.Mindmap.Persistence;

/// <summary>
/// The mindmap store's trash surface: marking rows as held, letting them go again, and destroying
/// them for good. Kept apart from <see cref="IMindmapStore"/> so ordinary persistence keeps reading
/// as the one live view of the library.
/// </summary>
/// <remarks>
/// Every method here commits on the store's own writer, so a capture and a save can never interleave.
/// A map takes only itself and is never blocked by a cascade. Folders are held by the library's trash
/// source, which marks maps through the store's folder capture methods.
/// </remarks>
public interface IMindmapTrashStore
{
    /// <summary>What a live map would show in the trash, or null when it is not live.</summary>
    Task<TrashSnapshot?> PrepareMapAsync(string mapId, CancellationToken cancellationToken = default);

    /// <summary>Marks a live map as held by the entry, and reports what was taken.</summary>
    Task<TrashSnapshot?> CaptureMapAsync(string mapId, string entryId, CancellationToken cancellationToken = default);

    /// <summary>Clears the entry's mark from the map it holds, rooting it if its folder is gone.</summary>
    Task<TrashRestore> RestoreMapAsync(string entryId, CancellationToken cancellationToken = default);

    /// <summary>Destroys the map the entry holds and queues the files it owned.</summary>
    Task PurgeMapAsync(string entryId, CancellationToken cancellationToken = default);

    /// <summary>Whether a map row carries this entry's mark.</summary>
    Task<bool> MapHoldsAsync(string entryId, CancellationToken cancellationToken = default);

    /// <summary>Every entry id currently marking a map and nothing else.</summary>
    Task<IReadOnlyCollection<string>> HeldMapEntryIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>Clears map marks without emitting restore copy, for reconciliation.</summary>
    Task ReleaseMapsAsync(IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken = default);

    /// <summary>
    /// Every map id in the database, held ones included. For a walk that has to see everything the
    /// store owns rather than everything the library shows, such as deciding whether a file is still
    /// referenced.
    /// </summary>
    Task<IReadOnlyList<string>> ListAllOwnedIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>Reads one map whether or not the trash holds it. Pairs with <see cref="ListAllOwnedIdsAsync"/>.</summary>
    Task<MindmapDocument?> LoadAllOwnedAsync(string id, CancellationToken cancellationToken = default);

    /// <summary>
    /// Ids of the maps the trash is holding. The library never lists them, but the ids stay taken, so
    /// a writer that has to put something new under one needs to know.
    /// </summary>
    Task<IReadOnlySet<string>> HeldMapIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>Ids of the library folders the trash is holding, on the same terms as <see cref="HeldMapIdsAsync"/>.</summary>
    Task<IReadOnlySet<string>> HeldFolderIdsAsync(CancellationToken cancellationToken = default);
}
