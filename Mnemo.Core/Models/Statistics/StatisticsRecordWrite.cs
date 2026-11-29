using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models.Statistics;

/// <summary>Timestamps and versions are assigned by the manager.</summary>
public sealed class StatisticsRecordWrite
{
    public string Namespace { get; init; } = string.Empty;
    public string Kind { get; init; } = string.Empty;
    public string Key { get; init; } = string.Empty;
    public string SourceModule { get; init; } = string.Empty;

    public IReadOnlyDictionary<string, StatValue> Fields { get; init; } = new Dictionary<string, StatValue>(StringComparer.Ordinal);

    /// <summary>Optional JSON metadata payload. When null on update the existing value is preserved.</summary>
    public string? MetadataJson { get; init; }
}
