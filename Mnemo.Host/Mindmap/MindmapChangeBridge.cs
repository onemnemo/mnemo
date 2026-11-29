using System.Text.Json;
using System.Text.Json.Nodes;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Services;
using Mnemo.Host.Events;
using Mnemo.Infrastructure.Services.Mindmap;

namespace Mnemo.Host.Mindmap;

public sealed class MindmapChangeBridge : IDisposable
{
    // Mirrored by EventType.MindmapChanged in the SPA.
    public const string EventName = "mindmap-changed";

    // Past this many rows the client refetches so a large delta does not stall the shared connection.
    private const int MaxDeltaRows = 400;

    private readonly IMindmapService _maps;
    private readonly IAppEventPublisher _events;
    private readonly ILoggerService _logger;

    public MindmapChangeBridge(IMindmapService maps, IAppEventPublisher events, ILoggerService logger)
    {
        _maps = maps;
        _events = events;
        _logger = logger;
        _maps.Changed += OnChanged;
    }

    private void OnChanged(object? sender, MindmapChangedEventArgs e)
    {
        // Publishing must stay cheap and non-blocking since the service raises this on the committing thread.
        try
        {
            var change = Carriable(e.Change);
            _events.Publish(new AppEvent(EventName, new
            {
                mapId = e.MapId,
                revision = e.Revision,
                baseRevision = e.Change?.BaseRevision ?? e.Revision,
                kind = e.Kind.ToString().ToLowerInvariant(),
                undo = Node(change?.Undo),
                redo = Node(change?.Redo),
                order = Node(change?.Order),
            }));
        }
        catch (Exception ex)
        {
            _logger.Error("Mindmap", $"Could not publish a change for mindmap '{e.MapId}'.", ex);
        }
    }

    // Null means the client should refetch.
    private static MindmapEditResult? Carriable(MindmapEditResult? change)
    {
        if (change is null || change.Undo is null || change.Redo is null || change.Order is null)
            return null;

        return Rows(change.Undo) + Rows(change.Redo) > MaxDeltaRows ? null : change;
    }

    private static int Rows(MindmapRestoreDelta delta) =>
        delta.Elements.Count + delta.Edges.Count + delta.Clusters.Count +
        delta.RemoveElementIds.Count + delta.RemoveEdgeIds.Count + delta.RemoveClusterRootIds.Count;

    // Plain web defaults would drop the type discriminator of element content.
    private static JsonNode? Node(object? value) =>
        value is null ? null : JsonSerializer.SerializeToNode(value, value.GetType(), MindmapDocumentSerializer.Options);

    public void Dispose() => _maps.Changed -= OnChanged;
}
