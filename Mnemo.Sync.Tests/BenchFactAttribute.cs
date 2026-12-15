namespace Mnemo.Sync.Tests;

/// <summary>Runs only when SYNC_BENCH=1. Run scripts/sync-bench.ps1 to produce the numbers.</summary>
public sealed class BenchFactAttribute : FactAttribute
{
    public BenchFactAttribute()
    {
        if (Environment.GetEnvironmentVariable("SYNC_BENCH") != "1")
            Skip = "Set SYNC_BENCH=1 to run the scan cost measurement.";
    }
}
