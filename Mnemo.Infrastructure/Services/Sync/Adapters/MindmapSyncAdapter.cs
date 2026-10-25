using System.Text.Json.Nodes;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Mindmap;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;
using Mnemo.Infrastructure.Services.Sync.Merge;

namespace Mnemo.Infrastructure.Services.Sync.Adapters;

/// <summary>
/// Syncs mind maps. A map travels as its stored document without the revision and modified time,
/// which are local bookkeeping. Folder placement and linked decks stay on the device until folders
/// and decks sync, because the ids they name may not exist on the other side.
/// </summary>
public sealed class MindmapSyncAdapter : ISyncPartialScanAdapter
{
    public const string KindName = "mindmap";

    private static readonly IReadOnlyList<JsonMerge.KeyedArray> Keyed = new[]
    {
        new JsonMerge.KeyedArray("elements", "id"),
        new JsonMerge.KeyedArray("edges", "id"),
    };

    private readonly IMindmapStore _store;

    public MindmapSyncAdapter(IMindmapStore store) => _store = store;

    public string Kind => KindName;

    public int SchemaVersion => 1;

    public int Tier => 10;

    public async Task<IReadOnlyList<SyncEntity>> ScanAsync(CancellationToken cancellationToken)
    {
        var library = await _store.GetLibraryAsync(cancellationToken).ConfigureAwait(false);
        return library
            .Select(entry => new SyncEntity(entry.Document.Id, Project(entry.Document)))
            .OrderBy(e => e.Id, StringComparer.Ordinal)
            .ToList();
    }

    public async Task<IReadOnlyList<SyncEntity>> ScanAsync(IReadOnlySet<string> entityIds, CancellationToken cancellationToken)
    {
        var found = new List<SyncEntity>();
        foreach (var id in entityIds.Order(StringComparer.Ordinal))
        {
            if (await TryLoadAsync(id, cancellationToken).ConfigureAwait(false) is { } document && document.Id == id)
                found.Add(new SyncEntity(id, Project(document)));
        }
        return found;
    }

    /// <summary>The live map, or null for one the library leaves out as unreadable, so both scans agree.</summary>
    private async Task<MindmapDocument?> TryLoadAsync(string id, CancellationToken cancellationToken)
    {
        try
        {
            return await _store.LoadAsync(id, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is System.Text.Json.JsonException or InvalidOperationException or NotSupportedException)
        {
            return null;
        }
    }

    public async Task<SyncApplyResult> ApplyAsync(string entityId, string? body, string? expectedLocalBody, CancellationToken cancellationToken)
    {
        var existing = await _store.LoadAsync(entityId, cancellationToken).ConfigureAwait(false);
        if ((existing is null ? null : Project(existing)) != expectedLocalBody)
            return new SyncApplyResult(SyncApplyStatus.Stale);

        if (body is null)
        {
            if (existing is not null)
                await _store.DeleteAsync(entityId, cancellationToken).ConfigureAwait(false);
            return new SyncApplyResult(SyncApplyStatus.Applied);
        }

        var incoming = Repair(Read(body) with { Id = entityId });
        var now = DateTime.UtcNow;
        var document = incoming with
        {
            Revision = (existing?.Revision ?? 0) + 1,
            CreatedAt = incoming.CreatedAt == default ? now : incoming.CreatedAt,
            ModifiedAt = now,
        };
        if (MindmapDocumentService.Validate(document) is { } error)
            throw new InvalidOperationException($"A synced mind map '{entityId}' broke an invariant: {error.Message}");

        // The store refuses a write while the trash holds a map under this id. The entity then reads
        // as absent next run, so the engine reports the conflict instead of spinning on it.
        if (!await _store.SaveAsync(document, MindmapDocumentService.FullSearchDelta(document), cancellationToken).ConfigureAwait(false))
            return new SyncApplyResult(SyncApplyStatus.Stale);

        var stored = await _store.LoadAsync(entityId, cancellationToken).ConfigureAwait(false);
        return new SyncApplyResult(SyncApplyStatus.Applied, stored is null ? null : Project(stored));
    }

    public string Merge(SyncMergeInput input)
    {
        var merged = JsonMerge.MergeKeyedDocument(
            Object(input.BaseBody), Object(input.LocalBody), input.LocalHlc,
            Object(input.RemoteBody), input.RemoteHlc, Keyed, keepBothOnClash: false);
        var document = Repair(Read(JsonMerge.Canonical(merged)) with { Id = input.EntityId });
        if (MindmapDocumentService.Validate(document) is not null)
            return Hlc.Compare(input.LocalHlc, input.RemoteHlc) > 0 ? input.LocalBody : input.RemoteBody;
        return Project(document);
    }

    private static string Project(MindmapDocument document)
    {
        var node = (JsonObject)JsonNode.Parse(MindmapDocumentSerializer.Serialize(document))!;
        node.Remove("revision");
        node.Remove("modifiedAt");
        return JsonMerge.Canonical(node);
    }

    private static MindmapDocument Read(string body) =>
        MindmapDocumentSerializer.Deserialize(body) ?? throw new InvalidOperationException("A synced mind map body was empty.");

    private static JsonObject Object(string? body) =>
        body is null ? new JsonObject() : (JsonObject)JsonNode.Parse(body)!;

    /// <summary>
    /// Brings a merged map back to a state the editor accepts. Two devices can each be valid and still
    /// disagree in a way that is not: one deletes an element another connects, or both reparent a
    /// node. The fixes depend only on the merged content, so every device repairs to the same map.
    /// </summary>
    private static MindmapDocument Repair(MindmapDocument document)
    {
        var elementIds = document.Elements.Select(e => e.Id).ToHashSet(StringComparer.Ordinal);
        var edges = document.Edges
            .Where(e => elementIds.Contains(e.FromId) && elementIds.Contains(e.ToId) && !elementIds.Contains(e.Id))
            .OrderBy(e => e.Id, StringComparer.Ordinal)
            .ToList();

        // One hierarchy parent per node: the lowest edge id keeps the place, the rest become links.
        var keep = new HashSet<string>(StringComparer.Ordinal);
        foreach (var group in edges.Where(e => e.Kind == EdgeKind.Hierarchy).GroupBy(e => e.ToId, StringComparer.Ordinal))
            keep.Add(group.First().Id);
        for (var i = 0; i < edges.Count; i++)
        {
            if (edges[i].Kind == EdgeKind.Hierarchy && !keep.Contains(edges[i].Id))
                edges[i] = edges[i] with { Kind = EdgeKind.Link };
        }

        // Break each hierarchy cycle at its highest edge id.
        while (FindCycle(edges) is { } cycle)
        {
            var worst = cycle.OrderByDescending(id => id, StringComparer.Ordinal).First();
            var index = edges.FindIndex(e => e.Id == worst);
            edges[index] = edges[index] with { Kind = EdgeKind.Link };
        }

        var kinds = document.Elements.ToDictionary(e => e.Id, e => e.Kind, StringComparer.Ordinal);
        var elements = document.Elements.Select(element =>
        {
            if (element.Content is not FrameContent frame)
                return element;
            var children = frame.ChildIds
                .Where(id => id != element.Id && kinds.TryGetValue(id, out var kind) && kind != ElementKind.Frame)
                .Distinct(StringComparer.Ordinal)
                .ToList();
            return children.Count == frame.ChildIds.Count ? element : element with { Content = frame with { ChildIds = children } };
        }).ToList();

        return MindmapContentNormalizer.RepairLoadedDocument(document with { Elements = elements, Edges = edges });
    }

    /// <summary>The ids of the hierarchy edges on one cycle, or null when the hierarchy is a forest.</summary>
    private static List<string>? FindCycle(List<MindmapEdge> edges)
    {
        var parentEdge = edges.Where(e => e.Kind == EdgeKind.Hierarchy).ToDictionary(e => e.ToId, StringComparer.Ordinal);
        foreach (var start in parentEdge.Keys.OrderBy(k => k, StringComparer.Ordinal))
        {
            var seen = new HashSet<string>(StringComparer.Ordinal) { start };
            var path = new List<string>();
            var current = start;
            while (parentEdge.TryGetValue(current, out var edge))
            {
                path.Add(edge.Id);
                if (edge.FromId == start)
                    return path;
                if (!seen.Add(edge.FromId))
                    break;
                current = edge.FromId;
            }
        }
        return null;
    }
}
