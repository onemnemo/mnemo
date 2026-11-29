using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Statistics;

namespace Mnemo.Core.Services;

/// <summary>Writes are checked against registered schemas. Without one only the structural rules apply.</summary>
public interface IStatisticsManager
{
    /// <summary>Fails with a conflict when the record exists. Use UpsertAsync to skip the check.</summary>
    Task<Result<StatisticsRecord>> CreateAsync(StatisticsRecordWrite write, CancellationToken cancellationToken = default);

    /// <summary>A non-null expectedVersion rejects the update when the stored version differs.</summary>
    Task<Result<StatisticsRecord>> UpdateAsync(
        StatisticsRecordWrite write,
        StatisticsFieldMergeMode mergeMode = StatisticsFieldMergeMode.Merge,
        long? expectedVersion = null,
        CancellationToken cancellationToken = default);

    Task<Result<StatisticsRecord>> UpsertAsync(
        StatisticsRecordWrite write,
        StatisticsFieldMergeMode mergeMode = StatisticsFieldMergeMode.Merge,
        CancellationToken cancellationToken = default);

    Task<Result<bool>> ExistsAsync(string ns, string kind, string key, CancellationToken cancellationToken = default);

    Task<Result<StatisticsRecord?>> GetAsync(string ns, string kind, string key, CancellationToken cancellationToken = default);

    /// <summary>A requested field that is missing from the record is omitted from the map.</summary>
    Task<Result<IReadOnlyDictionary<string, StatValue>?>> GetFieldsAsync(
        string ns,
        string kind,
        string key,
        IReadOnlyList<string> fieldNames,
        CancellationToken cancellationToken = default);

    /// <summary>Succeeds even when the record does not exist.</summary>
    Task<Result> DeleteAsync(string ns, string kind, string key, CancellationToken cancellationToken = default);

    Task<Result<long>> IncrementAsync(
        string ns,
        string kind,
        string key,
        string fieldName,
        long delta,
        string sourceModule,
        CancellationToken cancellationToken = default);

    Task<Result<IReadOnlyList<StatisticsRecord>>> QueryAsync(StatisticsQuery query, CancellationToken cancellationToken = default);

    Task<Result> RegisterSchemaAsync(StatisticsSchema schema, CancellationToken cancellationToken = default);

    Task<Result<StatisticsSchema?>> GetSchemaAsync(string ns, string kind, CancellationToken cancellationToken = default);

    Task<Result<IReadOnlyList<StatisticsSchema>>> ListSchemasAsync(string? ns = null, CancellationToken cancellationToken = default);
}
