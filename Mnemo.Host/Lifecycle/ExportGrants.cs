using System;
using System.Collections.Concurrent;
using System.Linq;
using System.Security.Cryptography;

namespace Mnemo.Host.Lifecycle;

/// <summary>A path is writable only when a native chooser just returned it, proven by a one-shot token. The page is never trusted to name a path.</summary>
public sealed class ExportGrants
{
    // Long enough for a large upload over loopback and short enough to lapse an abandoned dialog.
    public static readonly TimeSpan DefaultLifetime = TimeSpan.FromMinutes(5);

    private readonly ConcurrentDictionary<string, Grant> _grants = new(StringComparer.Ordinal);
    private readonly TimeSpan _lifetime;

    // Lets tests check the lapse without waiting.
    public ExportGrants(TimeSpan? lifetime = null) => _lifetime = lifetime ?? DefaultLifetime;

    private sealed record Grant(ExportTarget Target, DateTimeOffset Expires);

    public string Issue(ExportTarget target)
    {
        // Swept here rather than on a timer because this is the only point where the collection grows.
        Sweep();

        var token = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
        _grants[token] = new Grant(target, DateTimeOffset.UtcNow + _lifetime);
        return token;
    }

    public bool TryConsume(string? token, out ExportTarget? target)
    {
        target = null;
        if (string.IsNullOrWhiteSpace(token) || !_grants.TryRemove(token, out var grant))
            return false;

        // Removed even when expired so a lapsed token stays spent.
        if (grant.Expires <= DateTimeOffset.UtcNow)
            return false;

        target = grant.Target;
        return true;
    }

    private void Sweep()
    {
        var now = DateTimeOffset.UtcNow;
        foreach (var stale in _grants.Where(entry => entry.Value.Expires <= now).Select(entry => entry.Key).ToArray())
            _grants.TryRemove(stale, out _);
    }
}
