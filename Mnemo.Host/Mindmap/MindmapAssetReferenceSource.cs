using Mnemo.Core.Models.Mindmap;
using Mnemo.Host.Assets;
using Mnemo.Infrastructure.Services.Mindmap;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;

namespace Mnemo.Host.Mindmap;

// Trashed maps are read too since a restorable map keeps its images.
// A new file-storing content kind belongs in MindmapAssetReferences.Collect.
public sealed class MindmapAssetReferenceSource : IAssetReferenceSource
{
    private readonly IMindmapTrashStore _store;

    public MindmapAssetReferenceSource(IMindmapTrashStore store)
    {
        _store = store;
    }

    // Mindmaps need no migration so the source is always ready.
    public bool IsReady => true;

    public async Task<IReadOnlyCollection<string>> CollectReferencedIdsAsync(CancellationToken cancellationToken = default)
    {
        var ids = await _store.ListAllOwnedIdsAsync(cancellationToken).ConfigureAwait(false);

        var referenced = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var id in ids)
        {
            cancellationToken.ThrowIfCancellationRequested();

            MindmapDocument? map;
            try
            {
                map = await _store.LoadAllOwnedAsync(id, cancellationToken).ConfigureAwait(false);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                throw new InvalidOperationException(
                    $"Mindmap '{id}' could not be read; refusing to sweep against a partly read corpus.", ex);
            }

            // A purge between the two reads is why a listed map can be missing.
            if (map is null)
                throw new InvalidOperationException(
                    $"Mindmap '{id}' is listed but missing; refusing to sweep until the corpus reads consistently.");

            MindmapAssetReferences.Collect(map, referenced);
        }

        return referenced;
    }
}
