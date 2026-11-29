namespace Mnemo.Core.Models.Statistics;

public enum StatisticsFieldMergeMode
{
    /// <summary>Fields not present on the incoming write are preserved.</summary>
    Merge = 0,

    /// <summary>Any existing field absent from the write is removed.</summary>
    Replace = 1
}
