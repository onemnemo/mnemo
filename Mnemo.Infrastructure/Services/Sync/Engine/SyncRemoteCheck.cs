using System.Globalization;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.State;

namespace Mnemo.Infrastructure.Services.Sync.Engine;

/// <summary>The few state fields that tell whether a run has anything to do, readable without the entities.</summary>
/// <param name="MustRun">Sealed changes wait to go up, or an apply was interrupted.</param>
/// <param name="Waiting">Counts of the records, assets and rescans that wait on something else. A run is due only when they change.</param>
public sealed record SyncStateOutline(
    string DeviceId,
    long NextSeq,
    IReadOnlyDictionary<string, long> Cursors,
    IReadOnlySet<string> Quarantined,
    bool MustRun,
    string Waiting,
    long NextWantedTryMs)
{
    public static string WaitingMark(long pending, long unsent, long rescan) =>
        string.Create(CultureInfo.InvariantCulture, $"{pending}|{unsent}|{rescan}");

    public static SyncStateOutline From(SyncState state) => new(
        state.DeviceId,
        state.NextSeq,
        state.Cursors,
        state.Quarantined.Keys.ToHashSet(StringComparer.Ordinal),
        state.Outbox.Count > 0 || state.Applying is not null,
        WaitingMark(state.Pending.Count, state.UnsentBlobs.Count, state.RescanIds.Count),
        state.WantedBlobs.Count == 0 ? long.MaxValue : state.WantedBlobs.Values.Min(w => w.NextTryMs));
}

/// <summary>A store that can read the outline alone, which a frequent remote check needs to stay cheap.</summary>
public interface ISyncStateOutlineStore
{
    /// <summary>Null when the store holds no state yet.</summary>
    Task<SyncStateOutline?> ReadOutlineAsync(CancellationToken cancellationToken);
}

/// <summary>What the last whole run left: the library header it opened and what still waited.</summary>
public sealed record SyncRemoteBaseline(SyncObjectInfo Header, string Waiting);

/// <summary>
/// Decides from one listing whether a remote check needs a whole run. Anything it cannot explain,
/// such as a changed library header or a changeset that went missing, asks for the run, which is
/// where every such case is handled.
/// </summary>
public static class SyncRemoteCheck
{
    private static readonly SyncStateOutline Empty = new("", 1, new Dictionary<string, long>(), new HashSet<string>(), false, SyncStateOutline.WaitingMark(0, 0, 0), long.MaxValue);

    /// <summary>The baseline for later checks, once a whole run has finished. Null when there is nothing to compare with.</summary>
    public static async Task<SyncRemoteBaseline?> BaselineAsync(ISyncStateStore store, SyncObjectInfo? header, CancellationToken cancellationToken)
    {
        if (header is null)
            return null;
        var outline = await ReadAsync(store, cancellationToken).ConfigureAwait(false) ?? Empty;
        return new SyncRemoteBaseline(header, outline.Waiting);
    }

    /// <param name="baseline">From the last whole run. Without one the answer is always yes.</param>
    public static async Task<bool> NeedsRunAsync(ISyncTransport transport, ISyncStateStore store, TimeProvider time, SyncRemoteBaseline? baseline, CancellationToken cancellationToken)
    {
        if (baseline is null)
            return true;
        // A run that found nothing at all never saves, so no state is the same as an empty one.
        var outline = await ReadAsync(store, cancellationToken).ConfigureAwait(false) ?? Empty;
        if (outline.MustRun || outline.Waiting != baseline.Waiting
            || outline.NextWantedTryMs <= time.GetUtcNow().ToUnixTimeMilliseconds())
            return true;

        var headers = await transport.ListAsync("library/", null, cancellationToken).ConfigureAwait(false);
        if (headers.OrderBy(h => h.Name, StringComparer.Ordinal).LastOrDefault() != baseline.Header)
            return true;

        var newest = new Dictionary<string, long>(StringComparer.Ordinal);
        foreach (var info in await transport.ListAsync("devices/", null, cancellationToken).ConfigureAwait(false))
        {
            var parts = info.Name.Split('/');
            if (parts.Length != 4 || parts[2] != "c" || !parts[3].EndsWith(".chg", StringComparison.Ordinal)
                || !long.TryParse(parts[3].AsSpan(0, parts[3].Length - 4), NumberStyles.None, CultureInfo.InvariantCulture, out var seq))
                continue;
            newest[parts[1]] = Math.Max(newest.GetValueOrDefault(parts[1]), seq);
        }

        if (newest.GetValueOrDefault(outline.DeviceId) != outline.NextSeq - 1)
            return true;
        foreach (var (device, seq) in newest)
        {
            if (device != outline.DeviceId && !outline.Quarantined.Contains(device) && seq > outline.Cursors.GetValueOrDefault(device))
                return true;
        }
        return outline.Cursors.Any(c => c.Value > 0 && newest.GetValueOrDefault(c.Key) < c.Value);
    }

    private static async Task<SyncStateOutline?> ReadAsync(ISyncStateStore store, CancellationToken cancellationToken) =>
        store is ISyncStateOutlineStore light
            ? await light.ReadOutlineAsync(cancellationToken).ConfigureAwait(false)
            : await store.LoadAsync(cancellationToken).ConfigureAwait(false) is { } state ? SyncStateOutline.From(state) : null;
}
