using System.Text.Json.Nodes;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Sync;
using Mnemo.Infrastructure.Services.Mindmap;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;
using Mnemo.Infrastructure.Services.Mindmap.Trash;
using Mnemo.Sync.Merge;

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
    private readonly ITrashService _trash;

    public MindmapSyncAdapter(IMindmapStore store, ITrashService trash)
    {
        _store = store;
        _trash = trash;
    }

    public string Kind => KindName;

    public int SchemaVersion => 1;

    public int Tier => 10;

    public async Task<IReadOnlyList<SyncEntity>> ScanAsync(CancellationToken cancellationToken)
    {
        var library = await _store.GetLibraryAsync(cancellationToken).ConfigureAwait(false);
        var found = library.Select(entry => new SyncEntity(entry.Document.Id, Project(entry.Document))).ToList();

        // The library leaves out a map it cannot read. Loading that map fails the scan.
        var read = found.Select(e => e.Id).ToHashSet(StringComparer.Ordinal);
        foreach (var summary in await _store.ListAsync(cancellationToken).ConfigureAwait(false))
        {
            if (read.Contains(summary.Id))
                continue;
            var document = await LoadAsync(summary.Id, cancellationToken).ConfigureAwait(false)
                ?? throw new InvalidOperationException($"Could not read the mind map '{summary.Id}'.");
            if (document.Id == summary.Id)
                found.Add(new SyncEntity(document.Id, Project(document)));
        }
        return found.OrderBy(e => e.Id, StringComparer.Ordinal).ToList();
    }

    public async Task<IReadOnlyList<SyncEntity>> ScanAsync(IReadOnlySet<string> entityIds, CancellationToken cancellationToken)
    {
        var found = new List<SyncEntity>();
        foreach (var id in entityIds.Order(StringComparer.Ordinal))
        {
            if (await LoadAsync(id, cancellationToken).ConfigureAwait(false) is { } document && document.Id == id)
                found.Add(new SyncEntity(id, Project(document)));
        }
        return found;
    }

    /// <summary>
    /// The live map, or null when there is none. A map the scan leaves out is sent as deleted, so one that cannot be
    /// read fails the scan.
    /// </summary>
    private async Task<MindmapDocument?> LoadAsync(string id, CancellationToken cancellationToken)
    {
        try
        {
            return await _store.LoadAsync(id, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is System.Text.Json.JsonException or InvalidOperationException or NotSupportedException)
        {
            throw new InvalidOperationException($"Could not read the mind map '{id}'.", ex);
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
                await _trash.DeleteAsync(new[] { new TrashDeleteRequest(MindmapTrashSource.TrashKind, entityId) }, cancellationToken).ConfigureAwait(false);
            return new SyncApplyResult(SyncApplyStatus.Applied);
        }

        var incoming = Repair(Read(body) with { Id = entityId });
        if (MindmapDocumentService.Validate(Stamp(incoming, existing)) is { } error)
            throw new InvalidOperationException($"A synced mind map '{entityId}' broke an invariant: {error.Message}");

        // The store refuses a write while the trash holds a map under this id. Only then is the trash
        // read, so a new map costs nothing extra.
        if (!await SaveAsync(Stamp(incoming, existing), existing, cancellationToken).ConfigureAwait(false))
        {
            if (existing is not null
                || !await SyncTrashRevival.RestoreOwnAsync(_trash, MindmapTrashSource.TrashKind, entityId, cancellationToken).ConfigureAwait(false))
                return new SyncApplyResult(SyncApplyStatus.Stale);
            existing = await _store.LoadAsync(entityId, cancellationToken).ConfigureAwait(false);
            if (existing is null || !await SaveAsync(Stamp(incoming, existing), existing, cancellationToken).ConfigureAwait(false))
                return new SyncApplyResult(SyncApplyStatus.Stale);
        }

        var stored = await _store.LoadAsync(entityId, cancellationToken).ConfigureAwait(false);
        return new SyncApplyResult(SyncApplyStatus.Applied, stored is null ? null : Project(stored));
    }

    private static MindmapDocument Stamp(MindmapDocument incoming, MindmapDocument? existing)
    {
        var now = DateTime.UtcNow;
        return incoming with
        {
            Revision = (existing?.Revision ?? 0) + 1,
            CreatedAt = incoming.CreatedAt == default ? now : incoming.CreatedAt,
            ModifiedAt = now,
        };
    }

    // Checked against the revision read before, so an edit made since is never overwritten.
    private Task<bool> SaveAsync(MindmapDocument document, MindmapDocument? existing, CancellationToken cancellationToken) =>
        _store.SaveIfUnchangedAsync(document, MindmapDocumentService.FullSearchDelta(document), existing?.Revision ?? 0, cancellationToken);

    public string Merge(SyncMergeInput input)
    {
        var merged = JsonMerge.MergeKeyedDocument(
            Object(input.BaseBody), Object(input.LocalBody), input.LocalHlc,
            Object(input.RemoteBody), input.RemoteHlc, Keyed, keepBothOnClash: false, input.OlderBaseBodies);
        MergeClashedElements(merged, input);
        var document = Repair(Read(JsonMerge.Canonical(merged)) with { Id = input.EntityId });
        if (MindmapDocumentService.Validate(document) is not null)
            return Hlc.Compare(input.LocalHlc, input.RemoteHlc) > 0 ? input.LocalBody : input.RemoteBody;
        return Project(document);
    }

    /// <summary>
    /// An element both devices changed merges field by field, so a move on one device and new words on
    /// the other both stay, and a mark one device cleared stays cleared. When the content clashed and
    /// one side's text did not survive, that text goes into the element's meta, so the map can show it
    /// and nothing typed is lost without anyone seeing. A side that still holds the
    /// element as an older ancestor had it changed nothing, and the whole-element pick already stands.
    /// </summary>
    private static void MergeClashedElements(JsonObject merged, SyncMergeInput input)
    {
        if (merged["elements"] is not JsonArray elements)
            return;
        var b = Elements(Object(input.BaseBody));
        var l = Elements(Object(input.LocalBody));
        var r = Elements(Object(input.RemoteBody));
        var older = input.OlderBaseBodies.Select(o => Elements(Object(o))).ToList();
        for (var i = 0; i < elements.Count; i++)
        {
            var id = elements[i] is JsonObject current && current["id"] is JsonValue idValue && idValue.TryGetValue<string>(out var text) ? text : null;
            if (id is null
                || !b.TryGetValue(id, out var be) || !l.TryGetValue(id, out var le) || !r.TryGetValue(id, out var re)
                || JsonNode.DeepEquals(le, re) || JsonNode.DeepEquals(le, be) || JsonNode.DeepEquals(re, be)
                || older.Any(o => o.TryGetValue(id, out var past) && (JsonNode.DeepEquals(past, le) || JsonNode.DeepEquals(past, re))))
                continue;

            var element = JsonNode.Parse(JsonMerge.MergeObject(
                be.ToJsonString(), le.ToJsonString(), input.LocalHlc, re.ToJsonString(), input.RemoteHlc))!.AsObject();
            // The content is picked whole, so a side whose words differ from both the base and the kept
            // text lost them, even when the winning side changed only formatting.
            var before = Text(be);
            var kept = Text(element);
            var lost = new[] { Text(le), Text(re) }.FirstOrDefault(side => !string.IsNullOrEmpty(side) && side != before && side != kept);
            if (lost is not null)
            {
                if (element["meta"] is not JsonObject meta)
                    element["meta"] = meta = new JsonObject();
                meta[MindmapElement.SyncConflictMetaKey] = lost;
            }
            // A mark whose text the element now holds anyway has nothing left to show.
            if (element["meta"] is JsonObject marked
                && marked[MindmapElement.SyncConflictMetaKey] is JsonValue mark && mark.TryGetValue<string>(out var markText) && markText == kept)
            {
                marked.Remove(MindmapElement.SyncConflictMetaKey);
                if (marked.Count == 0)
                    element.Remove("meta");
            }
            elements[i] = element;
        }
    }

    private static Dictionary<string, JsonObject> Elements(JsonObject document)
    {
        var found = new Dictionary<string, JsonObject>(StringComparer.Ordinal);
        foreach (var element in (document["elements"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
        {
            if (element["id"] is JsonValue value && value.TryGetValue<string>(out var id))
                found[id] = element;
        }
        return found;
    }

    // The slot the 't' shorthand writes: text for most kinds, source for code, latex for math, and
    // title for links and frames.
    private static string? Text(JsonObject element)
    {
        if (element["content"] is not JsonObject content)
            return null;
        foreach (var slot in TextSlots)
        {
            if (content[slot] is JsonValue value && value.TryGetValue<string>(out var text))
                return text;
        }
        return null;
    }

    private static readonly string[] TextSlots = ["text", "source", "latex", "title"];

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
