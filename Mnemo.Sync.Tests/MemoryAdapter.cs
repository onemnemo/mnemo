using System.Text.Json.Nodes;
using Mnemo.Sync;
using Mnemo.Sync.Merge;

namespace Mnemo.Sync.Tests;

/// <summary>
/// An in-memory entity store for one kind. "row" bodies merge field by field and "doc" bodies merge
/// block by block. A kind with a parent kind refuses to apply until the parent exists.
/// </summary>
public sealed class MemoryAdapter : ISyncEntityAdapter
{
    private readonly bool _isDoc;
    private readonly Func<string, bool>? _parentExists;

    public MemoryAdapter(string kind, int tier, bool isDoc = false, Func<string, bool>? parentExists = null, int schemaVersion = 1)
    {
        Kind = kind;
        Tier = tier;
        SchemaVersion = schemaVersion;
        _isDoc = isDoc;
        _parentExists = parentExists;
    }

    public string Kind { get; }

    public int SchemaVersion { get; }

    public int Tier { get; }

    public Dictionary<string, string> Items { get; } = new(StringComparer.Ordinal);

    public int Applies { get; private set; }

    /// <summary>Says whether a vanished entity counts as a delete the user made directly.</summary>
    public Func<string, string?, bool>? Direct { get; set; }

    public bool CountsAsDirectDelete(string entityId, string? lastKnownBody) => Direct?.Invoke(entityId, lastKnownBody) ?? true;

    public Task<IReadOnlyList<SyncEntity>> ScanAsync(CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<SyncEntity>>(Items.OrderBy(i => i.Key, StringComparer.Ordinal).Select(i => new SyncEntity(i.Key, i.Value)).ToList());

    /// <summary>Runs once, just before the next apply, to stand in for a user edit made after the scan.</summary>
    public Action? BeforeApply { get; set; }

    /// <summary>
    /// Stands in for a store that cannot take a body as given, such as a folder move that would close
    /// a loop. It returns the body to store instead, or null to store the one given.
    /// </summary>
    public Func<string, string, string?>? Correct { get; set; }

    /// <summary>An entity whose apply throws, standing in for a store fault.</summary>
    public string? FailApplyFor { get; set; }

    public Task<SyncApplyResult> ApplyAsync(string entityId, string? body, string? expectedLocalBody, CancellationToken cancellationToken)
    {
        if (entityId == FailApplyFor)
            throw new InvalidOperationException($"The store refused '{entityId}'.");
        if (BeforeApply is { } hook)
        {
            BeforeApply = null;
            hook();
        }
        if (Items.GetValueOrDefault(entityId) != expectedLocalBody)
            return Task.FromResult(new SyncApplyResult(SyncApplyStatus.Stale));
        if (body is null)
        {
            Items.Remove(entityId);
            return Task.FromResult(new SyncApplyResult(SyncApplyStatus.Applied, null));
        }
        if (_parentExists is not null && JsonNode.Parse(body)?["parent"]?.GetValue<string>() is { } parent && !_parentExists(parent))
            return Task.FromResult(new SyncApplyResult(SyncApplyStatus.MissingDependency));
        Applies++;
        if (Correct?.Invoke(entityId, body) is { } corrected && corrected != body)
        {
            Items[entityId] = corrected;
            return Task.FromResult(new SyncApplyResult(SyncApplyStatus.Applied, corrected) { Corrected = true });
        }
        Items[entityId] = body;
        return Task.FromResult(new SyncApplyResult(SyncApplyStatus.Applied, body));
    }

    public string Merge(SyncMergeInput input) =>
        input.LocalBody.Length > 50_000 || input.RemoteBody.Length > 50_000
            ? throw new InvalidOperationException("Merge input keeps growing, the merge is not settling.")
            : MergeCore(input);

    private string MergeCore(SyncMergeInput input) => _isDoc
        ? JsonMerge.MergeBlockDocument(input.BaseBody, input.LocalBody, input.LocalHlc, input.RemoteBody, input.RemoteHlc, olderBases: input.OlderBaseBodies)
        : JsonMerge.MergeObject(input.BaseBody, input.LocalBody, input.LocalHlc, input.RemoteBody, input.RemoteHlc);

    public void Put(string id, string json) => Items[id] = JsonMerge.Canonicalize(json);

    public void Remove(string id) => Items.Remove(id);
}
