using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models.Statistics;

/// <summary>With no schema, well-formed writes are accepted without per-field validation.</summary>
public sealed class StatisticsSchema
{
    public string Namespace { get; init; } = string.Empty;
    public string Kind { get; init; } = string.Empty;
    public string Description { get; init; } = string.Empty;
    public IReadOnlyList<StatisticsFieldDefinition> Fields { get; init; } = Array.Empty<StatisticsFieldDefinition>();

    /// <summary>Writes containing undeclared fields are rejected when this is false.</summary>
    public bool AllowAdditionalFields { get; init; } = true;

    /// <summary>Maximum size of <c>MetadataJson</c> in bytes. 0 disables the cap.</summary>
    public int MaxMetadataBytes { get; init; }

    /// <summary>Empty lets any caller write. Other policy still applies.</summary>
    public IReadOnlyList<string> AllowedSourceModules { get; init; } = Array.Empty<string>();
}
