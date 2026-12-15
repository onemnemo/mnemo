namespace Mnemo.Sync;

/// <summary>
/// Keeps state a transport can always rebuild, such as its view of the remote listing. It saves a start from reading
/// everything again. Losing an entry costs time but never data.
/// </summary>
public interface ISyncCacheStore
{
    /// <summary>Returns null when there is no entry for <paramref name="key"/> or it cannot be read.</summary>
    Task<string?> GetAsync(string key, CancellationToken cancellationToken);

    /// <summary>Replaces the whole entry. A reader never sees half of a write.</summary>
    Task SetAsync(string key, string value, CancellationToken cancellationToken);

    /// <summary>Removes the entry. Removing one that is not there does nothing.</summary>
    Task DeleteAsync(string key, CancellationToken cancellationToken);
}
