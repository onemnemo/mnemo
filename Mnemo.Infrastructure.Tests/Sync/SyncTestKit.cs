using System.Text.Json.Nodes;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Assets;
using Mnemo.Infrastructure.Services.Sync.Crypto;
using Mnemo.Infrastructure.Services.Sync.Engine;
using Mnemo.Infrastructure.Services.Sync.Merge;
using Mnemo.Infrastructure.Services.Sync.State;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>The remote side shared by every device in a test.</summary>
public sealed class FakeSyncStore
{
    public SortedDictionary<string, byte[]> Objects { get; } = new(StringComparer.Ordinal);

    public Dictionary<string, long> WrittenAt { get; } = new(StringComparer.Ordinal);

    public long ListCalls { get; set; }

    /// <summary>Names of the objects in the order they were written.</summary>
    public List<string> WriteOrder { get; } = new();
}

/// <summary>
/// One device's view of the fake store, with faults it can be told to produce: a reply lost after
/// a successful write, lagging listings, and failures on demand.
/// </summary>
public sealed class FakeSyncTransport : ISyncTransport
{
    private readonly FakeSyncStore _store;

    public FakeSyncTransport(FakeSyncStore store)
    {
        _store = store;
    }

    public long MaxObjectBytes { get; set; } = 20 * 1024 * 1024;

    public TransportCapabilities Capabilities => new(MaxObjectBytes);

    /// <summary>A new object stays out of listings for this many list calls.</summary>
    public int ListLag { get; set; }

    /// <summary>Names this matches are left out of listings while reads by name still find them.</summary>
    public Func<string, bool>? HideFromListings { get; set; }

    /// <summary>The next write succeeds but reports a transient failure.</summary>
    public bool LoseNextPutReply { get; set; }

    public bool FailEverything { get; set; }

    /// <summary>Every write fails with this kind of failure.</summary>
    public SyncTransportFailure? FailPuts { get; set; }

    /// <summary>A put larger than <see cref="MaxObjectBytes"/> fails the way a real store refuses it.</summary>
    public bool EnforceMaxObjectBytes { get; set; }

    /// <summary>A put larger than this fails as too large although <see cref="Capabilities"/> promised room.</summary>
    public long? RefuseBeyondBytes { get; set; }

    /// <summary>Reads of the names this matches fail as transient.</summary>
    public Func<string, bool>? FailGetFor { get; set; }

    public List<string> Gets { get; } = new();

    public int Puts { get; private set; }

    public Task<IReadOnlyList<SyncObjectInfo>> ListAsync(string prefix, string? afterName, CancellationToken cancellationToken)
    {
        Fail();
        _store.ListCalls++;
        IReadOnlyList<SyncObjectInfo> result = _store.Objects
            .Where(o => o.Key.StartsWith(prefix, StringComparison.Ordinal))
            .Where(o => afterName is null || string.CompareOrdinal(o.Key, afterName) > 0)
            .Where(o => _store.ListCalls - _store.WrittenAt[o.Key] >= ListLag)
            .Where(o => HideFromListings?.Invoke(o.Key) != true)
            .Select(o => new SyncObjectInfo(o.Key, o.Value.Length))
            .ToList();
        return Task.FromResult(result);
    }

    public Task<byte[]> GetAsync(string name, CancellationToken cancellationToken)
    {
        Fail();
        Gets.Add(name);
        if (FailGetFor?.Invoke(name) == true)
            throw new SyncTransportException(SyncTransportFailure.Transient, "The read timed out.");
        return _store.Objects.TryGetValue(name, out var bytes)
            ? Task.FromResult((byte[])bytes.Clone())
            : throw new SyncTransportException(SyncTransportFailure.NotFound, name);
    }

    public Task<bool> PutNewAsync(string name, ReadOnlyMemory<byte> data, CancellationToken cancellationToken)
    {
        Fail();
        if (FailPuts is { } failure)
            throw new SyncTransportException(failure, "The store refused the write.");
        if ((EnforceMaxObjectBytes && data.Length > MaxObjectBytes) || (RefuseBeyondBytes is { } refuse && data.Length > refuse))
            throw new SyncTransportException(SyncTransportFailure.TooLarge, "The object is too large.");
        Puts++;
        if (_store.Objects.ContainsKey(name))
            return Task.FromResult(false);
        _store.Objects[name] = data.ToArray();
        _store.WriteOrder.Add(name);
        _store.WrittenAt[name] = _store.ListCalls;
        if (LoseNextPutReply)
        {
            LoseNextPutReply = false;
            throw new SyncTransportException(SyncTransportFailure.Transient, "The reply was lost.");
        }
        return Task.FromResult(true);
    }

    public Task DeleteAsync(string name, CancellationToken cancellationToken)
    {
        Fail();
        _store.Objects.Remove(name);
        return Task.CompletedTask;
    }

    private void Fail()
    {
        if (FailEverything)
            throw new SyncTransportException(SyncTransportFailure.Transient, "Offline.");
    }
}

public sealed class ManualTimeProvider : TimeProvider
{
    private DateTimeOffset _now = new(2026, 10, 24, 12, 0, 0, TimeSpan.Zero);

    public override DateTimeOffset GetUtcNow() => _now;

    public void Advance(TimeSpan by) => _now += by;
}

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
        Items[entityId] = body;
        return Task.FromResult(new SyncApplyResult(SyncApplyStatus.Applied, body));
    }

    public string Merge(SyncMergeInput input) =>
        input.LocalBody.Length > 50_000 || input.RemoteBody.Length > 50_000
            ? throw new InvalidOperationException("Merge input keeps growing, the merge is not settling.")
            : MergeCore(input);

    private string MergeCore(SyncMergeInput input) => _isDoc
        ? JsonMerge.MergeBlockDocument(input.BaseBody, input.LocalBody, input.LocalHlc, input.RemoteBody, input.RemoteHlc)
        : JsonMerge.MergeObject(input.BaseBody, input.LocalBody, input.LocalHlc, input.RemoteBody, input.RemoteHlc);

    public void Put(string id, string json) => Items[id] = JsonMerge.Canonicalize(json);

    public void Remove(string id) => Items.Remove(id);
}

/// <summary>One simulated device: its own stores, its own saved engine state and its own view of the remote.</summary>
public sealed class SyncDevice
{
    public const string Passphrase = "correct horse";

    /// <summary>A cheap stretch so the many engine tests do not each pay for a real one.</summary>
    public static readonly PassphraseKdf FastKdf = new("pbkdf2-sha256", 1000, "");

    private readonly FakeSyncStore _remote;
    private readonly ManualTimeProvider _time;
    private LibrarySession? _library;

    public SyncDevice(string id, FakeSyncStore remote, ManualTimeProvider time, int docSchema = 1, ISyncStateStore? state = null)
    {
        Id = id;
        _remote = remote;
        _time = time;
        Transport = new FakeSyncTransport(remote);
        Rows = new MemoryAdapter("row", 0);
        Docs = new MemoryAdapter("doc", 1, isDoc: true, parentExists: p => Rows.Items.ContainsKey(p), schemaVersion: docSchema);
        State = state ?? new InMemorySyncStateStore();
    }

    public string Id { get; }

    public FakeSyncTransport Transport { get; }

    public MemoryAdapter Rows { get; }

    public MemoryAdapter Docs { get; }

    public ISyncStateStore State { get; set; }

    public ISyncAssetStore? Assets { get; set; }

    public SyncPendingAssets? PendingAssets { get; set; }

    public SyncScan? Scan { get; set; }

    public async Task<SyncRunResult> RunAsync(SyncOptions? options = null, bool confirmBulkDelete = false)
    {
        _library ??= await LibrarySession.OpenOrCreateAsync(Transport, Passphrase, 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
        var engine = new SyncEngine(Transport, _library, new[] { Rows, Docs }, State, _time, Id, options, Assets, PendingAssets);
        return await engine.SyncOnceAsync(default, confirmBulkDelete, Scan);
    }

    /// <summary>An engine over this device's stores, for tests that drive it through a planner. Run the device once first.</summary>
    public SyncEngine Engine() =>
        new(Transport, _library ?? throw new InvalidOperationException("Run the device once first."), new[] { Rows, Docs }, State, _time, Id, null, Assets, PendingAssets);

    public async Task ClearQuarantineAsync(string? deviceId)
    {
        _library ??= await LibrarySession.OpenOrCreateAsync(Transport, Passphrase, 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
        var engine = new SyncEngine(Transport, _library, new[] { Rows, Docs }, State, _time, Id);
        await engine.ClearQuarantineAsync(deviceId, default);
    }

    /// <summary>Runs rounds over all devices until a whole round changes nothing.</summary>
    public static async Task SettleAsync(IReadOnlyList<SyncDevice> devices, int maxRounds = 30)
    {
        for (var round = 0; round < maxRounds; round++)
        {
            var activity = 0;
            foreach (var device in devices)
            {
                var result = await device.RunAsync();
                activity += result.Emitted + result.Applied + result.Merged;
                if (device.Snapshot().Length > 200_000)
                    throw new InvalidOperationException($"The state of {device.Id} keeps growing (round {round}).");
            }
            if (activity == 0)
                return;
        }
        throw new InvalidOperationException("The devices did not settle.");
    }

    public async Task<string> DescribeAsync()
    {
        var state = await State.LoadAsync(default);
        var entity = state?.Entities.GetValueOrDefault("doc/doc");
        if (entity is null)
            return Id + ": none";
        string V(Dictionary<string, long>? v) => v is null ? "-" : string.Join(",", v.OrderBy(k => k.Key).Select(k => k.Key + k.Value));
        return $"{Id}: heads {string.Join(" | ", entity.Heads.Select(h => V(h.Vv) + " @" + h.Hlc[10..]))} pending {state!.Pending.Count}";
    }

    public string Snapshot() =>
        string.Join("\n", Rows.Items.OrderBy(i => i.Key, StringComparer.Ordinal).Select(i => "row:" + i.Key + "=" + i.Value))
        + "\n"
        + string.Join("\n", Docs.Items.OrderBy(i => i.Key, StringComparer.Ordinal).Select(i => "doc:" + i.Key + "=" + i.Value));
}
