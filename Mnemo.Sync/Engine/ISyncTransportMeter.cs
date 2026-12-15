namespace Mnemo.Sync.Engine;

/// <summary>A transport that counts its requests and fixed waits for the log line of a run.</summary>
public interface ISyncTransportMeter
{
    /// <summary>What was used since the last call. Starts a new tally.</summary>
    SyncTally TakeUsage();
}
