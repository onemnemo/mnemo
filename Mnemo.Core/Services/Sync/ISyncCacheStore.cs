namespace Mnemo.Core.Services.Sync;

/// <summary>
/// Keeps state a transport can always rebuild, such as its view of the remote listing, so a start
/// does not have to read everything again. Losing an entry costs time, never data.
/// </summary>
public interface ISyncCacheStore
{
    /// <summary>The stored text for <paramref name="key"/>, or null when there is none or it cannot be read.</summary>
    Task<string?> GetAsync(string key, CancellationToken cancellationToken);

    /// <summary>Replaces the entry as a whole, so a reader never sees half of a write.</summary>
    Task SetAsync(string key, string value, CancellationToken cancellationToken);

    /// <summary>Removes the entry. Removing one that is not there does nothing.</summary>
    Task DeleteAsync(string key, CancellationToken cancellationToken);
}
