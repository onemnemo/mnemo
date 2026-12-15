namespace Mnemo.Sync;

/// <summary>An object listed in the remote store.</summary>
public sealed record SyncObjectInfo(string Name, long Size);

public sealed record TransportCapabilities(long MaxObjectBytes);

public enum SyncTransportFailure
{
    Unauthorized,
    RateLimited,
    Transient,
    QuotaExceeded,

    /// <summary>The store refuses this one object because of its size. The storage itself still has room.</summary>
    TooLarge,
    NotFound,
}

/// <summary>A transport failure with a kind that says whether to retry.</summary>
public sealed class SyncTransportException : Exception
{
    public SyncTransportException(SyncTransportFailure failure, string message, TimeSpan? retryAfter = null, Exception? inner = null)
        : base(message, inner)
    {
        Failure = failure;
        RetryAfter = retryAfter;
    }

    public SyncTransportFailure Failure { get; }

    public TimeSpan? RetryAfter { get; }
}

/// <summary>
/// A plain object store the sync engine can run on. It needs no ordering, no transactions and no conditional
/// overwrite. An object is written once and never changed. Each device only writes under its own prefix. Names use
/// <c>/</c> and sort ordinally.
/// </summary>
public interface ISyncTransport
{
    TransportCapabilities Capabilities { get; }

    /// <summary>
    /// Lists object names under <paramref name="prefix"/> in ordinal order. With <paramref name="afterName"/> only
    /// the names after it are listed. A new object can be missing from the list for a while.
    /// </summary>
    Task<IReadOnlyList<SyncObjectInfo>> ListAsync(string prefix, string? afterName, CancellationToken cancellationToken);

    /// <summary>Reads one object. Throws <see cref="SyncTransportException"/> with NotFound when it is absent.</summary>
    Task<byte[]> GetAsync(string name, CancellationToken cancellationToken);

    /// <summary>Creates an object. Returns false and writes nothing when the name already exists.</summary>
    Task<bool> PutNewAsync(string name, ReadOnlyMemory<byte> data, CancellationToken cancellationToken);

    Task DeleteAsync(string name, CancellationToken cancellationToken);
}
