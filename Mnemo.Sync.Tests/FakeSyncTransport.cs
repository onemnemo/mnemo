using Mnemo.Sync;

namespace Mnemo.Sync.Tests;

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
            .Select(o => new SyncObjectInfo(o.Key, o.Value.Length) { Tag = System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(o.Value).ToString(System.Globalization.CultureInfo.InvariantCulture) })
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
