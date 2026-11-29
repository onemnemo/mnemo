using System;
using System.Collections.Generic;
using System.Linq;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;

namespace Mnemo.Infrastructure.Services.Mindmap;

/// <summary>Each edit batch is assembled here because MindmapDocument is immutable.</summary>
internal sealed class MindmapWorkingDocument
{
    private readonly MindmapShortIdGenerator _idGenerator;

    private readonly Dictionary<string, MindmapElement> _elements = new();
    private readonly List<string> _elementOrder = new();
    private readonly Dictionary<string, MindmapEdge> _edges = new();
    private readonly List<string> _edgeOrder = new();
    private readonly Dictionary<string, ClusterSettings> _clusters = new();

    private readonly HashSet<string> _allIds = new();
    private readonly HashSet<string> _touched = new();
    private readonly HashSet<string> _removed = new();
    private readonly HashSet<string> _changeTouched = new();

    public string Id { get; }
    public string Title { get; private set; }
    public DateTime CreatedAt { get; }
    public MindmapCanvasOptions Canvas { get; private set; }

    public MindmapWorkingDocument(MindmapDocument document, MindmapShortIdGenerator idGenerator)
    {
        _idGenerator = idGenerator;
        Id = document.Id;
        Title = document.Title;
        CreatedAt = document.CreatedAt;
        Canvas = document.Canvas;

        foreach (var element in document.Elements)
        {
            _elements[element.Id] = element;
            _elementOrder.Add(element.Id);
            _allIds.Add(element.Id);
        }

        foreach (var edge in document.Edges)
        {
            _edges[edge.Id] = edge;
            _edgeOrder.Add(edge.Id);
            _allIds.Add(edge.Id);
        }

        foreach (var cluster in document.Clusters)
            _clusters[cluster.RootId] = cluster;
    }

    public MindmapWorkingDocument(string id, string title, DateTime createdAt, MindmapCanvasOptions canvas, MindmapShortIdGenerator idGenerator)
    {
        _idGenerator = idGenerator;
        Id = id;
        Title = title;
        CreatedAt = createdAt;
        Canvas = canvas;
    }

    public IEnumerable<MindmapElement> Elements => _elementOrder.Select(id => _elements[id]);

    public IEnumerable<MindmapEdge> Edges => _edgeOrder.Select(id => _edges[id]);

    public IReadOnlySet<string> ChangeTouchedIds => _changeTouched;

    public bool TryGetElement(string id, out MindmapElement element) => _elements.TryGetValue(id, out element!);

    public bool ContainsElement(string id) => _elements.ContainsKey(id);

    public bool TryGetEdge(string id, out MindmapEdge edge) => _edges.TryGetValue(id, out edge!);

    /// <summary>Reserves the id so later calls never return it.</summary>
    public string NewId()
    {
        var id = _idGenerator.Next(_allIds);
        _allIds.Add(id);
        return id;
    }

    public void AddElement(MindmapElement element) => InsertElementAt(element, _elementOrder.Count);

    /// <summary>Null inserts first. An unknown anchor appends at the end.</summary>
    public void InsertElement(MindmapElement element, string? afterId) =>
        InsertElementAt(element, IndexAfter(_elementOrder, afterId));

    private void InsertElementAt(MindmapElement element, int index)
    {
        _elements[element.Id] = element;
        _elementOrder.Insert(index, element.Id);
        _allIds.Add(element.Id);
        _touched.Add(element.Id);
        _changeTouched.Add(element.Id);
    }

    /// <summary>Keeps the element's position in the order.</summary>
    public void ReplaceElement(MindmapElement element)
    {
        _elements[element.Id] = element;
        _touched.Add(element.Id);
        _changeTouched.Add(element.Id);
    }

    public void RemoveElement(string id)
    {
        if (!_elements.Remove(id))
            return;

        _elementOrder.Remove(id);
        _allIds.Remove(id);
        _touched.Remove(id);
        _removed.Add(id);
        _changeTouched.Add(id);
        _clusters.Remove(id);
    }

    /// <summary>The order list is compacted once for the whole batch.</summary>
    public void RemoveElements(IReadOnlySet<string> ids)
    {
        var removedAny = false;
        foreach (var id in ids)
        {
            if (!_elements.Remove(id))
                continue;

            removedAny = true;
            _allIds.Remove(id);
            _touched.Remove(id);
            _removed.Add(id);
            _changeTouched.Add(id);
            _clusters.Remove(id);
        }

        // Compacting once against the survivors covers ids that were never present.
        if (removedAny)
            _elementOrder.RemoveAll(id => !_elements.ContainsKey(id));
    }

    /// <summary>Null appends at the end. A restore that needs first goes through InsertEdge.</summary>
    public void AddEdge(MindmapEdge edge, string? insertAfterEdgeId) =>
        InsertEdgeAt(edge, insertAfterEdgeId is null ? _edgeOrder.Count : IndexAfter(_edgeOrder, insertAfterEdgeId));

    /// <summary>Null inserts first. An unknown anchor appends at the end.</summary>
    public void InsertEdge(MindmapEdge edge, string? afterId) => InsertEdgeAt(edge, IndexAfter(_edgeOrder, afterId));

    private void InsertEdgeAt(MindmapEdge edge, int index)
    {
        _edges[edge.Id] = edge;
        _edgeOrder.Insert(index, edge.Id);
        _allIds.Add(edge.Id);
        _changeTouched.Add(edge.Id);
    }

    private static int IndexAfter(List<string> order, string? afterId)
    {
        if (afterId is null)
            return 0;

        var anchor = order.IndexOf(afterId);
        return anchor < 0 ? order.Count : anchor + 1;
    }

    public void RemoveEdge(string id)
    {
        if (!_edges.Remove(id))
            return;

        _edgeOrder.Remove(id);
        _allIds.Remove(id);
        _changeTouched.Add(id);
    }

    public void RemoveEdges(IReadOnlySet<string> ids)
    {
        var removedAny = false;
        foreach (var id in ids)
        {
            if (!_edges.Remove(id))
                continue;

            removedAny = true;
            _allIds.Remove(id);
            _changeTouched.Add(id);
        }

        if (removedAny)
            _edgeOrder.RemoveAll(id => !_edges.ContainsKey(id));
    }

    /// <summary>Does nothing for an unknown edge id.</summary>
    public void ReplaceEdge(MindmapEdge edge)
    {
        if (!_edges.ContainsKey(edge.Id))
            return;

        _edges[edge.Id] = edge;
        _changeTouched.Add(edge.Id);
    }

    public IEnumerable<MindmapEdge> IncidentEdges(string elementId) =>
        _edgeOrder.Select(id => _edges[id]).Where(e => e.FromId == elementId || e.ToId == elementId);

    public MindmapEdge? FindEdge(Func<MindmapEdge, bool> predicate)
    {
        foreach (var id in _edgeOrder)
        {
            var edge = _edges[id];
            if (predicate(edge))
                return edge;
        }

        return null;
    }

    public ClusterSettings GetOrDefaultCluster(string rootId) =>
        _clusters.TryGetValue(rootId, out var settings) ? settings : new ClusterSettings { RootId = rootId };

    public void SetCluster(string rootId, ClusterSettings settings)
    {
        _clusters[rootId] = settings;
        _changeTouched.Add(rootId);
    }

    public void RemoveCluster(string rootId)
    {
        if (_clusters.Remove(rootId))
            _changeTouched.Add(rootId);
    }

    public void SetCanvas(MindmapCanvasOptions canvas) => Canvas = canvas;

    public void SetTitle(string title) => Title = title;

    public MindmapDocument Materialize(long revision, DateTime modifiedAt) =>
        new()
        {
            Id = Id,
            Title = Title,
            SchemaVersion = 2,
            Revision = revision,
            CreatedAt = CreatedAt,
            ModifiedAt = modifiedAt,
            Elements = _elementOrder.Select(id => _elements[id]).ToList(),
            Edges = _edgeOrder.Select(id => _edges[id]).ToList(),
            Clusters = _clusters.Values.Where(c => _elements.ContainsKey(c.RootId)).ToList(),
            Canvas = Canvas,
        };

    /// <summary>Elements with no searchable text are removed from the mirror and never stored as empty rows.</summary>
    public MindmapSearchDelta BuildSearchDelta(bool fullReplace)
    {
        var upserts = new List<MindmapSearchEntry>();

        if (fullReplace)
        {
            foreach (var id in _elementOrder)
            {
                var text = MindmapSearchText.Extract(_elements[id]);
                if (!string.IsNullOrEmpty(text))
                    upserts.Add(new MindmapSearchEntry(id, text));
            }

            return new MindmapSearchDelta { Upserts = upserts, FullReplace = true };
        }

        var removed = new List<string>(_removed);
        foreach (var id in _touched)
        {
            if (!_elements.TryGetValue(id, out var element))
                continue;

            var text = MindmapSearchText.Extract(element);
            if (string.IsNullOrEmpty(text))
                removed.Add(id);
            else
                upserts.Add(new MindmapSearchEntry(id, text));
        }

        return new MindmapSearchDelta { Upserts = upserts, Removed = removed, FullReplace = false };
    }
}
