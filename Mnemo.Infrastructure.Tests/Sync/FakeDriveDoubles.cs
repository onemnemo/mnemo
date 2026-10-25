using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>A cache that lives as long as the test, so a second transport over it stands in for a restart.</summary>
public sealed class MemorySyncCacheStore : ISyncCacheStore
{
    public Dictionary<string, string> Entries { get; } = new(StringComparer.Ordinal);

    public int Writes { get; private set; }

    public Task<string?> GetAsync(string key, CancellationToken cancellationToken) =>
        Task.FromResult(Entries.TryGetValue(key, out var value) ? value : null);

    public Task SetAsync(string key, string value, CancellationToken cancellationToken)
    {
        Entries[key] = value;
        Writes++;
        return Task.CompletedTask;
    }

    public Task DeleteAsync(string key, CancellationToken cancellationToken)
    {
        Entries.Remove(key);
        return Task.CompletedTask;
    }
}

/// <summary>A token source that hands out a fixed token and counts forced refreshes.</summary>
public sealed class FakeTokenSource : IGoogleTokenSource
{
    public int Refreshes { get; private set; }

    /// <summary>This many next fetches fail as a token endpoint that could not be reached.</summary>
    public int Failures { get; set; }

    public Task<string> GetAccessTokenAsync(bool forceRefresh, CancellationToken cancellationToken)
    {
        if (Failures > 0)
        {
            Failures--;
            throw new SyncTransportException(SyncTransportFailure.Transient, "Google sign-in could not be reached.");
        }
        if (forceRefresh)
            Refreshes++;
        return Task.FromResult("test-token-" + Refreshes);
    }
}
