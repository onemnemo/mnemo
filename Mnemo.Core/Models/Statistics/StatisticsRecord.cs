using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models.Statistics;

/// <summary>Uniquely identified by the (Namespace, Kind, Key) triple.</summary>
public sealed class StatisticsRecord
{
    public string Namespace { get; init; } = string.Empty;

    public string Kind { get; init; } = string.Empty;

    public string Key { get; init; } = string.Empty;

    public DateTimeOffset CreatedAt { get; init; }

    public DateTimeOffset UpdatedAt { get; init; }

    public long Version { get; init; }

    public string SourceModule { get; init; } = string.Empty;

    /// <summary>Keys are case-sensitive ordinals.</summary>
    public IReadOnlyDictionary<string, StatValue> Fields { get; init; } = new Dictionary<string, StatValue>(StringComparer.Ordinal);

    public string? MetadataJson { get; init; }
}
