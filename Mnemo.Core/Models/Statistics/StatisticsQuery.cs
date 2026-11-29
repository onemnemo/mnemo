using System;

namespace Mnemo.Core.Models.Statistics;

public sealed class StatisticsQuery
{
    public string Namespace { get; init; } = string.Empty;
    public string? Kind { get; init; }

    public string? KeyPrefix { get; init; }

    public DateTimeOffset? UpdatedAfter { get; init; }

    public DateTimeOffset? UpdatedBefore { get; init; }

    /// <summary>0 or negative falls back to a sensible default.</summary>
    public int Limit { get; init; }

    public bool OrderByUpdatedDescending { get; init; } = true;
}
