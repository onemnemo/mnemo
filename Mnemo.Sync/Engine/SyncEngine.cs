using Mnemo.Sync;
using Mnemo.Sync.Assets;
using Mnemo.Sync.Crypto;
using Mnemo.Sync.State;

namespace Mnemo.Sync.Engine;

public sealed record SyncOptions(int BulkDeleteMinimum = 50, double BulkDeleteFraction = 0.2, int MaxBlobDownloadsPerRun = 500)
{
    /// <summary>A device writes a snapshot once this many changesets were written or read since its last one.</summary>
    public long SnapshotEvery { get; init; } = 256;

    /// <summary>A device with anything new writes a snapshot at least this often.</summary>
    public TimeSpan SnapshotMaxAge { get; init; } = TimeSpan.FromHours(24);

    /// <summary>A device with more unread changesets than this reads the newest snapshots first.</summary>
    public long JoinFromSnapshotsAbove { get; init; } = 300;

    /// <summary>A changeset younger than this is never deleted.</summary>
    public TimeSpan KeepChangesetsFor { get; init; } = TimeSpan.FromDays(7);

    /// <summary>A device that wrote nothing for this long no longer holds back the deletion of old changesets.</summary>
    public TimeSpan QuietDeviceAfter { get; init; } = TimeSpan.FromDays(90);

    public int MaxDeletesPerRun { get; init; } = 100;
}

/// <summary>A record this run could not apply. It stays pending for the next run.</summary>
/// <param name="Error">The type of the exception. Its message is left out because it can hold user text.</param>
public sealed record SyncApplyFailure(string Kind, string EntityId, string Error);

public sealed record SyncRunResult(
    int Emitted,
    int Fetched,
    int Applied,
    int Merged,
    int Pending,
    int Quarantined = 0,
    int BlobsUploaded = 0,
    int BlobsDownloaded = 0,
    int BlobsWanted = 0,
    int BlobsRejected = 0,
    int BlobsSkipped = 0)
{
    public IReadOnlyList<SyncApplyFailure> Failures { get; init; } = Array.Empty<SyncApplyFailure>();

    public int Failed => Failures.Count;

    /// <summary>The ids this run wrote into the local stores for each kind.</summary>
    public IReadOnlyDictionary<string, IReadOnlyList<string>> AppliedIds { get; init; } = new Dictionary<string, IReadOnlyList<string>>();

    /// <summary>
    /// The hint sequence read after the applies, for <see cref="SyncHints.Discard"/>. Zero without hints.
    /// </summary>
    public long HintMark { get; init; }

    /// <summary>Time per step of the run for the sync log.</summary>
    public SyncTally Profile { get; init; } = new();

    /// <summary>What the run read for local edits.</summary>
    public SyncScan Scan { get; init; } = SyncScan.Full;
}

public enum SyncPauseReason
{
    /// <summary>One scan found far more deleted entities than any user action produces.</summary>
    BulkDelete,

    /// <summary>The remote store holds changesets from this device id that this device did not write.</summary>
    DeviceIdentityConflict,

    /// <summary>The cloud holds a different library than the one this device was linked to.</summary>
    LibraryChanged,

    /// <summary>The cloud storage has no room left. Sealed changes wait in the outbox.</summary>
    StorageFull,

    /// <summary>The cloud account refused the device. Signing in again lets the run go on.</summary>
    SignedOut,

    /// <summary>The cloud refused a sealed change set for its size although it has room. The change set waits in the outbox.</summary>
    ChangesTooLarge,
}

/// <summary>The engine stopped on purpose and needs the user to look. Nothing was changed.</summary>
public sealed class SyncPausedException : Exception
{
    public SyncPausedException(SyncPauseReason reason, string message, Exception? inner = null)
        : base(message, inner)
    {
        Reason = reason;
    }

    public SyncPauseReason Reason { get; }

    /// <summary>The kind a bulk delete was found in.</summary>
    public string? Kind { get; init; }

    /// <summary>The number of items of <see cref="Kind"/> that are gone in a bulk delete.</summary>
    public int? Count { get; init; }

    /// <summary>The number of items of <see cref="Kind"/> before a bulk delete.</summary>
    public int? Total { get; init; }

    /// <summary>The pause a transport failure stands for. Null when it is an ordinary failure to retry.</summary>
    public static SyncPausedException? From(SyncTransportException ex) => ex.Failure switch
    {
        SyncTransportFailure.QuotaExceeded => new SyncPausedException(SyncPauseReason.StorageFull, "The cloud storage is full.", ex),
        SyncTransportFailure.Unauthorized => new SyncPausedException(SyncPauseReason.SignedOut, "The cloud account needs to be signed in again.", ex),
        SyncTransportFailure.TooLarge => new SyncPausedException(SyncPauseReason.ChangesTooLarge, "The cloud refused a set of changes as too large.", ex),
        _ => null,
    };
}

/// <summary>
/// Replicates entities between devices through a plain object store. Each run scans the adapters for local edits,
/// fetches what other devices wrote, merges concurrent versions and uploads sealed changesets. Every version has a
/// version vector. A newer version can be told from a concurrent one without a server that orders them.
/// </summary>
public sealed class SyncEngine
{
    private readonly ISyncTransport _transport;
    private readonly LibrarySession _library;
    private readonly Dictionary<string, ISyncEntityAdapter> _adapters;
    private readonly ISyncStateStore _store;
    private readonly TimeProvider _time;
    private readonly string _newDeviceId;
    private readonly SyncOptions _options;
    private readonly ISyncAssetStore? _assets;
    private readonly SyncPendingAssets? _pending;
    private readonly SyncHints? _hints;
    private readonly SemaphoreSlim _gate = new(1, 1);

    /// <param name="hints">Its sequence is read after the applies. The caller uses it to tell the hints they raised
    /// from a later edit.</param>
    public SyncEngine(
        ISyncTransport transport,
        LibrarySession library,
        IEnumerable<ISyncEntityAdapter> adapters,
        ISyncStateStore store,
        TimeProvider time,
        string newDeviceId,
        SyncOptions? options = null,
        ISyncAssetStore? assets = null,
        SyncPendingAssets? pending = null,
        SyncHints? hints = null)
    {
        _hints = hints;
        _transport = transport;
        _library = library;
        _adapters = adapters.ToDictionary(a => a.Kind, StringComparer.Ordinal);
        _store = store;
        _time = time;
        _newDeviceId = newDeviceId;
        _options = options ?? new SyncOptions();
        _assets = assets;
        _pending = pending;
    }

    /// <summary>
    /// Called once in a run as soon as it finds something to send, fetch, apply or download. Never called in a run
    /// that finds nothing.
    /// </summary>
    public Action? Working { get; init; }

    /// <summary>
    /// Called once in a run that wrote records into the local stores. It gets their ids for each kind. It is also
    /// called when the run fails or is cancelled after that because no later run names those records again.
    /// </summary>
    public Action<IReadOnlyDictionary<string, IReadOnlyList<string>>>? Applied { get; init; }

    /// <summary>
    /// Lets a quarantined device be read again after the user has seen why it was set aside. Its cursor stays and the
    /// next run retries the changeset that failed.
    /// </summary>
    public async Task ClearQuarantineAsync(string? deviceId, CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            var state = await _store.LoadAsync(cancellationToken).ConfigureAwait(false);
            if (state is null)
                return;
            if (deviceId is null)
                state.Quarantined.Clear();
            else
                state.Quarantined.Remove(deviceId);
            await _store.SaveAsync(state, cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }

    /// <summary>
    /// One full run. It is safe to call again after any failure and carries on where the last one stopped.
    /// </summary>
    /// <param name="confirmedDeletes">The kind and number of mass deletes the user agreed to. A larger number or
    /// another kind pauses again.</param>
    /// <param name="scan">The adapters to read for local edits. Everything by default.</param>
    public async Task<SyncRunResult> SyncOnceAsync(CancellationToken cancellationToken, IReadOnlyDictionary<string, int>? confirmedDeletes = null, SyncScan? scan = null)
    {
        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            var profile = new SyncTally();
            var state = await profile.TimeAsync("state.load", () => _store.LoadAsync(cancellationToken)).ConfigureAwait(false)
                ?? new SyncState { DeviceId = _newDeviceId };
            if (state.LibraryId.Length > 0 && state.LibraryId != _library.LibraryId)
            {
                throw new SyncPausedException(
                    SyncPauseReason.LibraryChanged,
                    "The cloud holds a different library than the one this device was linked to.");
            }
            state.LibraryId = _library.LibraryId;
            state.PinnedLibraryVersion = Math.Max(state.PinnedLibraryVersion, _library.HeaderVersion);
            var run = new SyncRun(_transport, _library, _adapters, _store, _time, _options, state, confirmedDeletes, _assets, _pending)
            {
                Scan = scan ?? SyncScan.Full,
                Hints = _hints,
                Profile = profile,
                Working = Working,
            };
            try
            {
                return await run.ExecuteAsync(cancellationToken).ConfigureAwait(false);
            }
            catch (SyncTransportException ex) when (SyncPausedException.From(ex) is not null)
            {
                throw SyncPausedException.From(ex)!;
            }
            finally
            {
                if (run.AppliedIds is { Count: > 0 } ids)
                    Applied?.Invoke(ids);
            }
        }
        finally
        {
            _gate.Release();
        }
    }
}
