using System.Diagnostics;
using System.Globalization;
using Mnemo.Sync;
using Mnemo.Sync.Engine;

namespace Mnemo.Host.Sync;

/// <summary>
/// The one log line of a run. It records what started it, what it read and where its time and requests went.
/// </summary>
internal sealed class SyncRunLog
{
    private readonly SyncTrigger _trigger;
    private readonly ISyncTransportMeter? _meter;
    private readonly Stopwatch _watch = Stopwatch.StartNew();

    private SyncRunLog(SyncTrigger trigger, ISyncTransportMeter? meter)
    {
        _trigger = trigger;
        _meter = meter;
    }

    /// <summary>Steps outside the engine, such as opening the library.</summary>
    public SyncTally Steps { get; } = new();

    /// <summary>Starts timing a run. Requests the transport counted before it are dropped.</summary>
    public static SyncRunLog Start(SyncTrigger trigger, ISyncTransport? transport)
    {
        var meter = transport as ISyncTransportMeter;
        meter?.TakeUsage();
        return new SyncRunLog(trigger, meter);
    }

    public string Finished(SyncRunResult result) => string.Create(
        CultureInfo.InvariantCulture,
        $"Sync run {_trigger} scan={result.Scan.Describe()} took {_watch.ElapsedMilliseconds}ms: emitted {result.Emitted}, fetched {result.Fetched}, applied {result.Applied}, failed {result.Failed}, pending {result.Pending}, blobs up {result.BlobsUploaded} down {result.BlobsDownloaded} skipped {result.BlobsSkipped} rejected {result.BlobsRejected}. "
        + $"Steps: {Steps}, {result.Profile}. Drive: {Usage()}.");

    public string NothingNew() => string.Create(
        CultureInfo.InvariantCulture,
        $"Sync run {_trigger} found nothing new in {_watch.ElapsedMilliseconds}ms. Steps: {Steps}. Drive: {Usage()}.");

    public string Failed(Exception ex) => string.Create(
        CultureInfo.InvariantCulture,
        $"Sync run {_trigger} stopped after {_watch.ElapsedMilliseconds}ms with {ex.GetType().Name}. Steps: {Steps}. Drive: {Usage()}.");

    private string Usage()
    {
        if (_meter is null)
            return "not measured";
        var usage = _meter.TakeUsage();
        var requests = usage.Snapshot().Where(u => !u.Name.StartsWith("wait.", StringComparison.Ordinal) && !u.Name.StartsWith("token.", StringComparison.Ordinal)).Sum(u => u.Count);
        return string.Create(CultureInfo.InvariantCulture, $"{requests} requests, {usage}");
    }
}
