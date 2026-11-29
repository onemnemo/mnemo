using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Statistics;

namespace Mnemo.Infrastructure.Services.Statistics;

internal interface IStatisticsStore
{
    Task<StatisticsRecord?> GetAsync(string ns, string kind, string key, CancellationToken cancellationToken = default);

    Task<bool> ExistsAsync(string ns, string kind, string key, CancellationToken cancellationToken = default);

    Task<StatisticsRecord> InsertAsync(StatisticsRecord record, CancellationToken cancellationToken = default);

    /// <summary>Returns null when expectedVersion is set and the stored version differs.</summary>
    Task<StatisticsRecord?> UpdateAsync(StatisticsRecord record, long? expectedVersion, CancellationToken cancellationToken = default);

    Task DeleteAsync(string ns, string kind, string key, CancellationToken cancellationToken = default);

    Task<System.Collections.Generic.IReadOnlyList<StatisticsRecord>> QueryAsync(StatisticsQuery query, CancellationToken cancellationToken = default);
}
