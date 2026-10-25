namespace Mnemo.Infrastructure.Services.Sync.Engine;

/// <summary>A transport that counts its requests and fixed waits, so a run can log where its time went.</summary>
public interface ISyncTransportMeter
{
    /// <summary>What was used since the last call, which starts a new tally.</summary>
    SyncTally TakeUsage();
}
