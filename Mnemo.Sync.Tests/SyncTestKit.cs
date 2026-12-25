using System.Text.Json.Nodes;
using Mnemo.Sync;
using Mnemo.Sync.Assets;
using Mnemo.Sync.Crypto;
using Mnemo.Sync.Engine;
using Mnemo.Sync.Merge;
using Mnemo.Sync.State;

namespace Mnemo.Sync.Tests;

/// <summary>One simulated device with its own stores, engine state and view of the remote.</summary>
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

    /// <summary>Used by runs that pass no options of their own.</summary>
    public SyncOptions? Options { get; set; }

    public async Task<SyncRunResult> RunAsync(SyncOptions? options = null, IReadOnlyDictionary<string, int>? confirmedDeletes = null)
    {
        _library ??= await LibraryTestKit.OpenOrCreateAsync(Transport, Passphrase, 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
        var engine = new SyncEngine(Transport, _library, new[] { Rows, Docs }, State, _time, Id, options ?? Options, Assets, PendingAssets);
        return await engine.SyncOnceAsync(default, confirmedDeletes, Scan);
    }

    /// <summary>
    /// An engine over the stores of this device for tests that use a planner. Run the device once first.
    /// </summary>
    public SyncEngine Engine() =>
        new(Transport, _library ?? throw new InvalidOperationException("Run the device once first."), new[] { Rows, Docs }, State, _time, Id, null, Assets, PendingAssets);

    public async Task ClearQuarantineAsync(string? deviceId)
    {
        _library ??= await LibraryTestKit.OpenOrCreateAsync(Transport, Passphrase, 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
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
