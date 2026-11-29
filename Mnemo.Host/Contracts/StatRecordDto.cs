using Mnemo.Core.Models.Statistics;

namespace Mnemo.Host.Contracts;

/// <summary>
/// Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.
/// Provenance and version fields are left off because nothing over HTTP reads them.
/// </summary>
public sealed record StatRecordDto(
    string Ns,
    string Kind,
    string Key,
    DateTimeOffset UpdatedAt,
    IReadOnlyDictionary<string, StatValueDto> Fields)
{
    public static StatRecordDto FromModel(StatisticsRecord model) => new(
        model.Namespace,
        model.Kind,
        model.Key,
        model.UpdatedAt,
        model.Fields.ToDictionary(field => field.Key, field => StatValueDto.FromModel(field.Value), StringComparer.Ordinal));
}

/// <summary>
/// Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.
/// The value is sent as a string so precision survives past 2^53.
/// </summary>
public sealed record StatValueDto(string Type, string Value)
{
    public static StatValueDto FromModel(StatValue value) => new(TagFor(value.Type), value.ToString());

    /// <summary>Callers compare against this tag. Renaming it would break every such check.</summary>
    private static string TagFor(StatValueType type) => type switch
    {
        StatValueType.Boolean => "boolean",
        StatValueType.Integer => "integer",
        StatValueType.Decimal => "decimal",
        StatValueType.String => "string",
        StatValueType.DateTime => "dateTime",
        // Serving unknown tags beats throwing because one unknown field would fail the whole record.
        _ => "unknown"
    };
}
