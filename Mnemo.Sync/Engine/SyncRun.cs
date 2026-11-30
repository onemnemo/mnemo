using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Mnemo.Sync;
using Mnemo.Sync.Assets;
using Mnemo.Sync.Crypto;
using Mnemo.Sync.State;

namespace Mnemo.Sync.Engine;

/// <summary>One sync run over a loaded state. The steps live in the partial files next to this one.</summary>
internal sealed partial class SyncRun
{
    private readonly ISyncTransport _transport;
    private readonly LibrarySession _library;
    private readonly Dictionary<string, ISyncEntityAdapter> _adapters;
    private readonly ISyncStateStore _store;
    private readonly SyncOptions _options;
    private readonly TimeProvider _time;
    private readonly SyncState _state;
    private readonly HlcClock _clock;
    private readonly bool _confirmBulkDelete;
    private readonly ISyncAssetStore? _assets;
    private readonly SyncPendingAssets? _pending;
    private int _emitted;
    private int _fetched;
    private int _applied;
    private int _merged;
    private int _failed;
    private long _hintMark;
    private readonly Dictionary<string, List<string>> _appliedIds = new(StringComparer.Ordinal);

    /// <summary>Which adapters this run scans for local edits. A device that is joining always scans everything.</summary>
    public SyncScan Scan { get; init; } = SyncScan.Full;

    public SyncHints? Hints { get; init; }

    public SyncRun(
        ISyncTransport transport,
        LibrarySession library,
        Dictionary<string, ISyncEntityAdapter> adapters,
        ISyncStateStore store,
        TimeProvider time,
        SyncOptions options,
        SyncState state,
        bool confirmBulkDelete,
        ISyncAssetStore? assets,
        SyncPendingAssets? pending)
    {
        _transport = transport;
        _library = library;
        _adapters = adapters;
        _store = store;
        _options = options;
        _time = time;
        _state = state;
        _clock = new HlcClock(time, state.DeviceId, state.ClockWall, state.ClockCounter);
        _confirmBulkDelete = confirmBulkDelete;
        _assets = assets;
        _pending = pending;
    }

    /// <summary>Time per step of this run, and how many state saves it made.</summary>
    public SyncTally Profile { get; init; } = new();

    public Action? Working { get; init; }

    private bool _working;

    private void NoteWork()
    {
        if (_working)
            return;
        _working = true;
        Working?.Invoke();
    }

    public async Task<SyncRunResult> ExecuteAsync(CancellationToken ct)
    {
        _pending?.Replace(_state.WantedBlobs.Keys);
        await Profile.TimeAsync("identity", () => CheckIdentityAsync(ct)).ConfigureAwait(false);
        await RecoverInterruptedApplyAsync(ct).ConfigureAwait(false);
        await Profile.TimeAsync("upload.first", () => UploadAsync(ct)).ConfigureAwait(false);

        // A device with no history of its own, such as a reinstall, reads the cloud first so its
        // local copies join the library as the oldest versions instead of overwriting newer ones.
        var joining = _state.IsFresh;
        if (joining)
            await Profile.TimeAsync("pull", () => PullAsync(ct)).ConfigureAwait(false);

        var scanned = await ScanAsync(joining, joining ? SyncScan.Full : Scan, ct).ConfigureAwait(false);
        await Profile.TimeAsync("seal", () => SealAsync(scanned, ct)).ConfigureAwait(false);

        if (!joining)
            await Profile.TimeAsync("pull", () => PullAsync(ct)).ConfigureAwait(false);
        await Profile.TimeAsync("apply", () => ApplyPendingAsync(ct)).ConfigureAwait(false);
        _hintMark = Hints?.Sequence ?? 0;
        await SeedBlobsAsync(ct).ConfigureAwait(false);
        await Profile.TimeAsync("blobs.download", () => DownloadWantedAsync(ct)).ConfigureAwait(false);

        await Profile.TimeAsync("upload", () => UploadAsync(ct)).ConfigureAwait(false);
        await Profile.TimeAsync("snapshot", () => WriteSnapshotAsync(ct)).ConfigureAwait(false);
        await Profile.TimeAsync("cleanup", () => CleanupAsync(ct)).ConfigureAwait(false);
        return new SyncRunResult(
            _emitted, _fetched, _applied, _merged, _state.Pending.Count, _state.Quarantined.Count, _failed,
            _blobsUploaded, _blobsDownloaded, _state.WantedBlobs.Count, _blobsRejected, _blobsSkipped)
        {
            AppliedIds = _appliedIds.ToDictionary(k => k.Key, k => (IReadOnlyList<string>)k.Value, StringComparer.Ordinal),
            HintMark = _hintMark,
            Profile = Profile,
            Scan = joining ? SyncScan.Full : Scan,
        };
    }

    private void NoteApplied(string kind, string id)
    {
        if (!_appliedIds.TryGetValue(kind, out var ids))
            _appliedIds[kind] = ids = new List<string>();
        ids.Add(id);
    }

    internal static string HashOf(string? body) =>
        body is null ? "" : Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(body)));

    internal static string EntityKey(string kind, string id) => kind + "/" + id;

    private static string ChangesetName(string deviceId, long seq) =>
        string.Create(CultureInfo.InvariantCulture, $"devices/{deviceId}/c/{seq:D12}.chg");

    private static string Aad(string libraryId, string deviceId, long seq) =>
        string.Create(CultureInfo.InvariantCulture, $"{libraryId}|cs|{deviceId}|{seq}");

    private static bool TryParseSeq(string name, out long seq)
    {
        seq = 0;
        var file = name[(name.LastIndexOf('/') + 1)..];
        return file.EndsWith(".chg", StringComparison.Ordinal)
            && long.TryParse(file.AsSpan(0, file.Length - 4), NumberStyles.None, CultureInfo.InvariantCulture, out seq);
    }

    private async Task SaveAsync(CancellationToken ct)
    {
        _state.ClockWall = _clock.WallMs;
        _state.ClockCounter = _clock.Counter;
        await Profile.TimeAsync("state.save", () => _store.SaveAsync(_state, ct)).ConfigureAwait(false);
    }

    /// <summary>
    /// A restored backup or a copied profile reuses a device id whose changesets are already in
    /// the store. Writing on would fork that device's history, so the run stops instead.
    /// </summary>
    private async Task CheckIdentityAsync(CancellationToken ct)
    {
        // The newest changeset always stays, so it is usually what shows this. A listing can trail a
        // write, so old changesets deleted past this copy's next number, or a snapshot that covers
        // it, show it too.
        var own = await _transport.ListAsync($"devices/{_state.DeviceId}/", null, ct).ConfigureAwait(false);
        var lowest = long.MaxValue;
        foreach (var info in own)
        {
            var ahead = false;
            if (TryParseChangeset(info.Name, out _, out var seq))
            {
                ahead = seq >= _state.NextSeq;
                lowest = Math.Min(lowest, seq);
            }
            else if (TryParseSnapshot(info.Name, out _, out _, out var covered))
            {
                ahead = covered >= _state.NextSeq;
            }
            if (ahead || (lowest != long.MaxValue && lowest > _state.NextSeq))
            {
                throw new SyncPausedException(
                    SyncPauseReason.DeviceIdentityConflict,
                    "The cloud already holds changes from this device that this copy never wrote.");
            }
        }
    }

    /// <summary>
    /// A crash between an adapter write and the state save leaves the store holding a value the
    /// state does not know about yet. If the store matches what the interrupted write was going to
    /// leave, or what the pending records resolve to, the state adopts it, so the scan does not
    /// mistake the applied value for a user edit.
    /// </summary>
    private async Task RecoverInterruptedApplyAsync(CancellationToken ct)
    {
        if (_state.Applying is not { } key)
            return;

        var separator = key.IndexOf('/', StringComparison.Ordinal);
        var kind = separator > 0 ? key[..separator] : key;
        var id = separator > 0 ? key[(separator + 1)..] : "";
        if (_adapters.TryGetValue(kind, out var adapter))
        {
            var scanned = adapter is ISyncPartialScanAdapter partial
                ? await partial.ScanAsync(new HashSet<string>(StringComparer.Ordinal) { id }, ct).ConfigureAwait(false)
                : await adapter.ScanAsync(ct).ConfigureAwait(false);
            var local = scanned.FirstOrDefault(e => e.Id == id)?.Body;
            _state.Entities.TryGetValue(key, out var entity);
            var recorded = entity?.Hash ?? "";
            if (HashOf(local) != recorded && (local is not null || entity is not null))
            {
                var heads = SyncResolver.Reduce((entity?.Heads ?? new List<SyncRecord>()).Concat(
                    _state.Pending.Where(r => r.Kind == kind && r.EntityId == id)));
                var expected = _state.ApplyingHash is not null && HashOf(local) == _state.ApplyingHash
                    || heads.Count > 0 && HashOf(SyncResolver.Resolve(adapter, id, heads)) == HashOf(local);
                if (expected)
                {
                    entity ??= new EntityState { Kind = kind, Id = id };
                    entity.Body = local;
                    entity.Deleted = local is null;
                    entity.Hash = HashOf(local);
                    _state.Entities[key] = entity;
                    _state.DirtyEntities.Add(key);
                    NoteWantedBlobs(local);
                }
                else
                {
                    _state.RescanIds.Add(key);
                }
            }
        }
        _state.Applying = null;
        _state.ApplyingHash = null;
        await SaveAsync(ct).ConfigureAwait(false);
    }
}
