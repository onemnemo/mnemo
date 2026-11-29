using System.Collections.Generic;

namespace Mnemo.Core.Models.Statistics;

public sealed class StatisticsFieldDefinition
{
    public string Name { get; init; } = string.Empty;
    public StatValueType Type { get; init; }

    public bool Required { get; init; }

    public StatValue? DefaultValue { get; init; }

    /// <summary>Ignored for non-numeric types.</summary>
    public StatValue? MinValue { get; init; }

    /// <summary>Ignored for non-numeric types.</summary>
    public StatValue? MaxValue { get; init; }

    /// <summary>Ignored when null or empty.</summary>
    public IReadOnlyList<string>? AllowedStringValues { get; init; }
}
