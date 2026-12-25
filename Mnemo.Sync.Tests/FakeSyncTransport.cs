using Mnemo.Sync;

namespace Mnemo.Sync.Tests;

/// <summary>The remote side shared by every device in a test.</summary>
public sealed class FakeSyncStore
{
    public SortedDictionary<string, byte[]> Objects { get; } = new(StringComparer.Ordinal);

    public Dictionary<string, long> WrittenAt { get; } = new(StringComparer.Ordinal);

    public long ListCalls { get; set; }

    /// <summary>Objects have the time they were written if this is set.</summary>
    public Func<DateTimeOffset>? Clock { get; set; }

    public Dictionary<string, DateTimeOffset> CreatedAt { get; } = new(StringComparer.Ordinal);

    public int Deletes { get; set; }

    /// <summary>Names of the objects in the order they were written.</summary>
    public List<string> WriteOrder { get; } = new();
}

/// <summary>
/// The view one device has of the fake store. It can lose the reply to a write, delay listings and fail on demand.
/// </summary>
public sealed class FakeSyncTransport : ISyncTransport
{
    private readonly FakeSyncStore _store;

    public FakeSyncTransport(FakeSyncStore store)
    {
        _store = store;
    }

    public long MaxObjectBytes { get; set; } = 20 * 1024 * 1024;

    public TransportCapabilities Capabilities => new(MaxObjectBytes) { MaxParallelReads = MaxParallelReads };

    public int MaxParallelReads { get; set; } = 1;

    /// <summary>How long each read waits.</summary>
    public TimeSpan ReadDelay { get; set; }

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

    /// <summary>Deletes of the names this matches fail as transient.</summary>
    public Func<string, bool>? FailDeleteFor { get; set; }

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
            .Select(o => new SyncObjectInfo(o.Key, o.Value.Length)
            {
                Tag = System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(o.Value).ToString(System.Globalization.CultureInfo.InvariantCulture),
                Created = _store.CreatedAt.TryGetValue(o.Key, out var created) ? created : null,
            })
            .ToList();
        return Task.FromResult(result);
    }

    public async Task<byte[]> GetAsync(string name, CancellationToken cancellationToken)
    {
        Fail();
        lock (Gets)
            Gets.Add(name);
        if (ReadDelay > TimeSpan.Zero)
            await Task.Delay(ReadDelay, cancellationToken);
        if (FailGetFor?.Invoke(name) == true)
            throw new SyncTransportException(SyncTransportFailure.Transient, "The read timed out.");
        lock (_store)
        {
            return _store.Objects.TryGetValue(name, out var bytes)
                ? (byte[])bytes.Clone()
                : throw new SyncTransportException(SyncTransportFailure.NotFound, name);
        }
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
        if (_store.Clock is { } clock)
            _store.CreatedAt[name] = clock();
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
        if (FailDeleteFor?.Invoke(name) == true)
            throw new SyncTransportException(SyncTransportFailure.Transient, "The delete timed out.");
        if (_store.Objects.Remove(name))
            _store.Deletes++;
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
