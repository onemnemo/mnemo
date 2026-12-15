using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Mindmap;

namespace Mnemo.Infrastructure.Services.Mindmap.Persistence;

public interface IMindmapStore
{
    /// <summary>Safe to call more than once.</summary>
    Task InitializeAsync(CancellationToken cancellationToken = default);

    /// <summary>Null when no map has that id.</summary>
    Task<MindmapDocument?> LoadAsync(string id, CancellationToken cancellationToken = default);

    /// <summary>Reads only the indexed columns and never deserializes a document.</summary>
    Task<IReadOnlyList<MindmapDocumentSummary>> ListAsync(CancellationToken cancellationToken = default);

    /// <summary>Null when neither matches a live map.</summary>
    Task<MindmapIdentity?> ResolveAsync(string sidOrId, CancellationToken cancellationToken = default);

    /// <summary>Returns false and writes nothing when the trash holds a map under that id.</summary>
    Task<bool> SaveAsync(MindmapDocument document, MindmapSearchDelta searchDelta, CancellationToken cancellationToken = default);

    /// <summary>
    /// <see cref="SaveAsync(MindmapDocument, MindmapSearchDelta, CancellationToken)"/> that writes only while the
    /// stored map is still at <paramref name="expectedRevision"/>. 0 means it must not exist yet. Returns false when
    /// the revision differs or the trash holds the map.
    /// </summary>
    Task<bool> SaveIfUnchangedAsync(MindmapDocument document, MindmapSearchDelta searchDelta, long expectedRevision, CancellationToken cancellationToken = default);

    Task DeleteAsync(string id, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<MindmapSearchHit>> SearchAsync(string mapId, string query, int limit, CancellationToken cancellationToken = default);

    /// <summary>Returns one hit per map. The limit counts maps.</summary>
    Task<IReadOnlyList<MindmapSearchMatch>> SearchAllAsync(string query, int limit, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<MindmapLibraryEntry>> GetLibraryAsync(CancellationToken cancellationToken = default);

    Task<IReadOnlyList<MindmapFolder>> GetFoldersAsync(CancellationToken cancellationToken = default);

    Task SaveFolderAsync(MindmapFolder folder, CancellationToken cancellationToken = default);

    /// <summary>A null folderId moves the map to the root.</summary>
    Task SetFolderAsync(string mapId, string? folderId, CancellationToken cancellationToken = default);

    Task SetFavoriteAsync(string mapId, bool isFavorite, CancellationToken cancellationToken = default);

    /// <summary>Oldest first.</summary>
    Task<IReadOnlyList<StyleTemplate>> GetStyleTemplatesAsync(CancellationToken cancellationToken = default);

    /// <summary>Creation time is kept across updates.</summary>
    Task SaveStyleTemplateAsync(StyleTemplate template, CancellationToken cancellationToken = default);

    Task DeleteStyleTemplateAsync(string id, CancellationToken cancellationToken = default);
}
