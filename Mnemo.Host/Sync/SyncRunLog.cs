using System.Diagnostics;
using System.Globalization;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Engine;

namespace Mnemo.Host.Sync;

/// <summary>The one log line a run leaves: what started it, what it read, and where its time and requests went.</summary>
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

    /// <summary>Steps the coordinator times around the engine, such as opening the library.</summary>
    public SyncTally Steps { get; } = new();

    /// <summary>Starts timing a run. Usage the transport gathered before it, such as a probe, is dropped.</summary>
    public static SyncRunLog Start(SyncTrigger trigger, ISyncTransport? transport)
    {
        var meter = transport as ISyncTransportMeter;
        meter?.TakeUsage();
        return new SyncRunLog(trigger, meter);
    }

    public string Finished(SyncRunResult result) => string.Create(
        CultureInfo.InvariantCulture,
        $"Sync run {_trigger} scan={result.Scan.Describe()} took {_watch.ElapsedMilliseconds}ms: emitted {result.Emitted}, fetched {result.Fetched}, applied {result.Applied}, blobs up {result.BlobsUploaded} down {result.BlobsDownloaded}. "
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
