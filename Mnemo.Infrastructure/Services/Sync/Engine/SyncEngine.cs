using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Codec;
using Mnemo.Infrastructure.Services.Sync.Crypto;
using Mnemo.Infrastructure.Services.Sync.State;

namespace Mnemo.Infrastructure.Services.Sync.Engine;

public sealed record SyncOptions(int BulkDeleteMinimum = 50, double BulkDeleteFraction = 0.2);

public sealed record SyncRunResult(int Emitted, int Fetched, int Applied, int Merged, int Pending);

public enum SyncPauseReason
{
    /// <summary>One scan found far more deleted entities than any user action produces.</summary>
    BulkDelete,

    /// <summary>The remote store holds changesets from this device id that this device did not write.</summary>
    DeviceIdentityConflict,

    /// <summary>The cloud holds a different library than the one this device was linked to.</summary>
    LibraryChanged,
}

/// <summary>The engine stopped on purpose and needs the user to look. Nothing was changed.</summary>
public sealed class SyncPausedException : Exception
{
    public SyncPausedException(SyncPauseReason reason, string message)
        : base(message)
    {
        Reason = reason;
    }

    public SyncPauseReason Reason { get; }
}

/// <summary>
/// Replicates entities between devices through a dumb object store. Each run scans the adapters
/// for local edits, fetches what other devices wrote, merges concurrent versions and uploads one
/// sealed changeset. Every version carries a version vector, so the engine can tell a newer
/// version from a concurrent one without any server ordering.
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
    private readonly SemaphoreSlim _gate = new(1, 1);

    public SyncEngine(
        ISyncTransport transport,
        LibrarySession library,
        IEnumerable<ISyncEntityAdapter> adapters,
        ISyncStateStore store,
        TimeProvider time,
        string newDeviceId,
        SyncOptions? options = null)
    {
        _transport = transport;
        _library = library;
        _adapters = adapters.ToDictionary(a => a.Kind, StringComparer.Ordinal);
        _store = store;
        _time = time;
        _newDeviceId = newDeviceId;
        _options = options ?? new SyncOptions();
    }

    /// <summary>One full run. Safe to call again after any failure, a run resumes where the last one stopped.</summary>
    public async Task<SyncRunResult> SyncOnceAsync(CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            var state = await _store.LoadAsync(cancellationToken).ConfigureAwait(false)
                ?? new SyncState { DeviceId = _newDeviceId };
            if (state.LibraryId.Length > 0 && state.LibraryId != _library.LibraryId)
            {
                throw new SyncPausedException(
                    SyncPauseReason.LibraryChanged,
                    "The cloud holds a different library than the one this device was linked to.");
            }
            state.LibraryId = _library.LibraryId;
            state.PinnedLibraryVersion = Math.Max(state.PinnedLibraryVersion, _library.HeaderVersion);
            var run = new Run(this, state, new HlcClock(_time, state.DeviceId, state.ClockWall, state.ClockCounter));
            return await run.ExecuteAsync(cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }

    private static string HashOf(string? body) =>
        body is null ? "" : Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(body)));

    private static string EntityKey(string kind, string id) => kind + "/" + id;

    private static string ChangesetName(string deviceId, long seq) =>
        string.Create(CultureInfo.InvariantCulture, $"devices/{deviceId}/c/{seq:D12}.chg");

    private static string Aad(string libraryId, string deviceId, long seq) =>
        string.Create(CultureInfo.InvariantCulture, $"{libraryId}|cs|{deviceId}|{seq}");

    private sealed class Run
    {
        private readonly SyncEngine _e;
        private readonly SyncState _state;
        private readonly HlcClock _clock;
        private int _emitted;
        private int _fetched;
        private int _applied;
        private int _merged;

        public Run(SyncEngine engine, SyncState state, HlcClock clock)
        {
            _e = engine;
            _state = state;
            _clock = clock;
        }

        public async Task<SyncRunResult> ExecuteAsync(CancellationToken ct)
        {
            await CheckIdentityAsync(ct).ConfigureAwait(false);
            await UploadAsync(ct).ConfigureAwait(false);

            var scanned = await ScanAsync(ct).ConfigureAwait(false);
            await SealAsync(scanned, ct).ConfigureAwait(false);

            await PullAsync(ct).ConfigureAwait(false);
            await ApplyPendingAsync(ct).ConfigureAwait(false);

            await UploadAsync(ct).ConfigureAwait(false);
            return new SyncRunResult(_emitted, _fetched, _applied, _merged, _state.Pending.Count);
        }

        private async Task SaveAsync(CancellationToken ct)
        {
            _state.ClockWall = _clock.WallMs;
            _state.ClockCounter = _clock.Counter;
            await _e._store.SaveAsync(_state, ct).ConfigureAwait(false);
        }

        /// <summary>
        /// A restored backup or a copied profile reuses a device id whose changesets are already in
        /// the store. Writing on would fork that device's history, so the run stops instead.
        /// </summary>
        private async Task CheckIdentityAsync(CancellationToken ct)
        {
            var own = await _e._transport.ListAsync($"devices/{_state.DeviceId}/c/", null, ct).ConfigureAwait(false);
            foreach (var info in own)
            {
                if (TryParseSeq(info.Name, out var seq) && seq >= _state.NextSeq)
                {
                    throw new SyncPausedException(
                        SyncPauseReason.DeviceIdentityConflict,
                        "The cloud already holds changes from this device that this copy never wrote.");
                }
            }
        }

        private async Task<List<SyncRecord>> ScanAsync(CancellationToken ct)
        {
            var found = new List<(ISyncEntityAdapter Adapter, SyncEntity Entity)>();
            var missing = new List<(ISyncEntityAdapter Adapter, EntityState State)>();
            foreach (var adapter in _e._adapters.Values)
            {
                var entities = await adapter.ScanAsync(ct).ConfigureAwait(false);
                var seen = new HashSet<string>(StringComparer.Ordinal);
                foreach (var entity in entities)
                {
                    seen.Add(entity.Id);
                    _state.Entities.TryGetValue(EntityKey(adapter.Kind, entity.Id), out var known);
                    if (known is null || known.Deleted || known.Hash != HashOf(entity.Body))
                        found.Add((adapter, entity));
                }

                var live = _state.Entities.Values.Where(s => s.Kind == adapter.Kind && !s.Deleted).ToList();
                var gone = live.Where(s => !seen.Contains(s.Id)).ToList();
                if (gone.Count > _e._options.BulkDeleteMinimum && gone.Count > live.Count * _e._options.BulkDeleteFraction)
                {
                    throw new SyncPausedException(
                        SyncPauseReason.BulkDelete,
                        $"{gone.Count} of {live.Count} {adapter.Kind} items are gone at once.");
                }
                missing.AddRange(gone.Select(g => (adapter, g)));
            }

            var records = new List<SyncRecord>();
            foreach (var (adapter, entity) in found)
                records.Add(Emit(adapter, entity.Id, entity.Body));
            foreach (var (adapter, gone) in missing)
                records.Add(Emit(adapter, gone.Id, null));
            return records;
        }

        /// <summary>
        /// Records a local edit. The new record descends from every head the device holds, so it
        /// replaces them all, and the value it started from is its merge base.
        /// </summary>
        private SyncRecord Emit(ISyncEntityAdapter adapter, string id, string? body)
        {
            var key = EntityKey(adapter.Kind, id);
            _state.Entities.TryGetValue(key, out var state);
            state ??= new EntityState { Kind = adapter.Kind, Id = id };
            var known = KnownVector(state.Heads);
            var record = new SyncRecord(
                adapter.Kind,
                id,
                _clock.Next(),
                VersionVector.Increment(known, _state.DeviceId),
                adapter.SchemaVersion,
                body is null,
                body,
                known.Count > 0 && state.Body is not null ? known : null,
                state.Body);
            state.Heads = new List<SyncRecord> { record };
            state.Body = body;
            state.Deleted = body is null;
            state.Hash = HashOf(body);
            _state.Entities[key] = state;
            _emitted++;
            return record;
        }

        private static Dictionary<string, long> KnownVector(IEnumerable<SyncRecord> heads)
        {
            var known = new Dictionary<string, long>(StringComparer.Ordinal);
            foreach (var head in heads)
                known = VersionVector.Join(known, head.Vv);
            return known;
        }

        /// <summary>
        /// Seals records into changesets that fit the transport's object size and saves them with
        /// the state change, before anything is uploaded. Compression only shrinks an object, so a
        /// raw size budget of half the limit is safe.
        /// </summary>
        private async Task SealAsync(List<SyncRecord> records, CancellationToken ct)
        {
            var budget = Math.Max(1, _e._transport.Capabilities.MaxObjectBytes / 2);
            var batch = new List<SyncRecord>();
            long size = 0;
            foreach (var record in records)
            {
                var weight = (record.Body?.Length ?? 0) + (record.BaseBody?.Length ?? 0) + 256L;
                if (batch.Count > 0 && size + weight > budget)
                {
                    SealBatch(batch);
                    batch = new List<SyncRecord>();
                    size = 0;
                }
                batch.Add(record);
                size += weight;
            }
            if (batch.Count > 0)
                SealBatch(batch);
            if (records.Count > 0)
                await SaveAsync(ct).ConfigureAwait(false);
        }

        private void SealBatch(List<SyncRecord> batch)
        {
            var seq = _state.NextSeq++;
            var packed = SyncCodec.Pack(new SyncChangeset(_state.DeviceId, seq, batch));
            var sealedBytes = _e._library.Sealer.Seal(packed, Aad(_e._library.LibraryId, _state.DeviceId, seq));
            _state.Outbox.Add(new OutboxItem { Seq = seq, Bytes = sealedBytes, Hash = HashOf(Convert.ToBase64String(sealedBytes)) });
        }

        private async Task UploadAsync(CancellationToken ct)
        {
            while (_state.Outbox.Count > 0)
            {
                var item = _state.Outbox[0];
                var name = ChangesetName(_state.DeviceId, item.Seq);
                if (!await _e._transport.PutNewAsync(name, item.Bytes, ct).ConfigureAwait(false))
                {
                    // A lost reply to an earlier attempt leaves the very same bytes behind. Anything
                    // else in this slot means another history is using this device id.
                    var existing = await _e._transport.GetAsync(name, ct).ConfigureAwait(false);
                    if (HashOf(Convert.ToBase64String(existing)) != item.Hash)
                    {
                        throw new SyncPausedException(
                            SyncPauseReason.DeviceIdentityConflict,
                            "A different changeset already sits in this device's slot.");
                    }
                }
                _state.Outbox.RemoveAt(0);
                await SaveAsync(ct).ConfigureAwait(false);
            }
        }

        private async Task PullAsync(CancellationToken ct)
        {
            var all = await _e._transport.ListAsync("devices/", null, ct).ConfigureAwait(false);
            var devices = all
                .Select(i => i.Name.Split('/'))
                .Where(p => p.Length > 1 && p[1] != _state.DeviceId)
                .Select(p => p[1])
                .Distinct(StringComparer.Ordinal)
                .Order(StringComparer.Ordinal)
                .ToList();

            foreach (var device in devices)
            {
                _state.Cursors.TryGetValue(device, out var cursor);
                var after = cursor > 0 ? ChangesetName(device, cursor) : null;
                var listed = await _e._transport.ListAsync($"devices/{device}/c/", after, ct).ConfigureAwait(false);
                var expected = cursor + 1;
                foreach (var info in listed.OrderBy(i => i.Name, StringComparer.Ordinal))
                {
                    // A gap means a later object is visible before an earlier one. Waiting is safe,
                    // skipping would lose the earlier changes for good.
                    if (!TryParseSeq(info.Name, out var seq) || seq != expected)
                        break;
                    var bytes = await _e._transport.GetAsync(info.Name, ct).ConfigureAwait(false);
                    var changeset = SyncCodec.Unpack(_e._library.Sealer.Open(bytes, Aad(_e._library.LibraryId, device, seq)));
                    if (changeset.DeviceId != device || changeset.Seq != seq)
                        throw new SyncIntegrityException("A changeset does not belong to the slot it was found in.");
                    _state.Pending.AddRange(changeset.Records);
                    _fetched += changeset.Records.Count;
                    cursor = seq;
                    expected++;
                }
                _state.Cursors[device] = cursor;
                await SaveAsync(ct).ConfigureAwait(false);
            }
        }

        private async Task ApplyPendingAsync(CancellationToken ct)
        {
            // Parents before children, so a card is never tried before its deck. Deletes run last and
            // children first, so a deck is never removed while its cards still wait to be removed.
            var ordered = _state.Pending
                .OrderBy(r => r.Deleted ? 1 : 0)
                .ThenBy(r => (_e._adapters.TryGetValue(r.Kind, out var a) ? a.Tier : int.MaxValue) * (r.Deleted ? -1 : 1))
                .ThenBy(r => r.Hlc, StringComparer.Ordinal)
                .ToList();

            foreach (var record in ordered)
            {
                if (!_e._adapters.TryGetValue(record.Kind, out var adapter) || record.SchemaVersion > adapter.SchemaVersion)
                    continue;

                var outcome = await ProcessAsync(adapter, record, ct).ConfigureAwait(false);
                if (outcome)
                {
                    _state.Pending.Remove(record);
                    _clock.Observe(record.Hlc);
                    await SaveAsync(ct).ConfigureAwait(false);
                }
            }
        }

        /// <summary>Returns true when the record is dealt with and can leave the pending list.</summary>
        private async Task<bool> ProcessAsync(ISyncEntityAdapter adapter, SyncRecord record, CancellationToken ct)
        {
            var key = EntityKey(record.Kind, record.EntityId);
            _state.Entities.TryGetValue(key, out var state);
            state ??= new EntityState { Kind = record.Kind, Id = record.EntityId, Deleted = true };

            // A record that an existing head already contains adds nothing.
            if (state.Heads.Any(h => VersionVector.Compare(record.Vv, h.Vv) is VersionOrder.Equal or VersionOrder.Before))
                return true;

            var heads = state.Heads
                .Where(h => VersionVector.Compare(h.Vv, record.Vv) != VersionOrder.Before)
                .Append(record)
                .ToList();
            var resolved = Resolve(adapter, record.EntityId, heads);

            var stored = state.Body;
            if (resolved != state.Body)
            {
                if (resolved is null && state.Deleted)
                {
                    stored = null;
                }
                else
                {
                    var applied = await adapter.ApplyAsync(record.EntityId, resolved, state.Deleted ? null : state.Body, ct).ConfigureAwait(false);
                    if (applied.Status != SyncApplyStatus.Applied)
                        return false;
                    stored = applied.StoredBody;
                }
                _applied++;
            }

            if (heads.Count > 1)
                _merged++;
            state.Heads = heads;
            state.Body = stored;
            state.Deleted = stored is null;
            state.Hash = HashOf(stored);
            _state.Entities[key] = state;
            return true;
        }

        /// <summary>
        /// The entity's value given every concurrent head. The heads are folded in stamp order, so
        /// the answer depends only on which records exist, never on the order they arrived in.
        /// </summary>
        private static string? Resolve(ISyncEntityAdapter adapter, string entityId, List<SyncRecord> heads)
        {
            if (heads.Count == 1)
                return heads[0].Body;

            // Live edits merge with each other first. A delete is only weighed against the result, so
            // a delete that sorts between two edits cannot swallow one of them.
            var live = heads.Where(h => !h.Deleted).OrderBy(h => h.Hlc, StringComparer.Ordinal).ToList();
            var newestDelete = heads.Where(h => h.Deleted).Select(h => h.Hlc).DefaultIfEmpty(null).Max(StringComparer.Ordinal);
            if (live.Count == 0)
                return null;

            var body = live[0].Body!;
            var hlc = live[0].Hlc;
            var vv = new Dictionary<string, long>(live[0].Vv);
            for (var i = 1; i < live.Count; i++)
            {
                var next = live[i];
                body = adapter.Merge(new SyncMergeInput(
                    entityId,
                    ChooseBase(heads, vv, next.Vv),
                    body,
                    hlc,
                    next.Body!,
                    next.Hlc));
                hlc = next.Hlc;
                vv = VersionVector.Join(vv, next.Vv);
            }

            // The newer stamp wins, so a later edit revives a deleted entity.
            return newestDelete is not null && Hlc.Compare(newestDelete, hlc) > 0 ? null : body;
        }

        /// <summary>
        /// The merge base is the newest recorded ancestor of both sides. The candidates come from the
        /// records themselves, so every device picks the same one.
        /// </summary>
        private static string? ChooseBase(List<SyncRecord> heads, Dictionary<string, long> left, Dictionary<string, long> right)
        {
            Dictionary<string, long>? bestVv = null;
            string? bestBody = null;
            foreach (var head in heads)
            {
                if (head.BaseVv is null || head.BaseBody is null || !VersionVector.IsCommonAncestor(head.BaseVv, left, right))
                    continue;
                if (bestVv is null
                    || VersionVector.Total(head.BaseVv) > VersionVector.Total(bestVv)
                    || (VersionVector.Total(head.BaseVv) == VersionVector.Total(bestVv)
                        && string.CompareOrdinal(head.BaseBody, bestBody) > 0))
                {
                    bestVv = head.BaseVv;
                    bestBody = head.BaseBody;
                }
            }
            return bestBody;
        }

        private static bool TryParseSeq(string name, out long seq)
        {
            seq = 0;
            var file = name[(name.LastIndexOf('/') + 1)..];
            return file.EndsWith(".chg", StringComparison.Ordinal)
                && long.TryParse(file.AsSpan(0, file.Length - 4), NumberStyles.None, CultureInfo.InvariantCulture, out seq);
        }
    }
}
