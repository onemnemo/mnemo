using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>Loading whole notes would parse every block for nothing. This is a projection.</summary>
public interface INoteSummaryStore
{
    /// <summary>Leaves out any id with no stored row. Keeps the order it was handed because callers sorting on equal keys depend on it.</summary>
    Task<IReadOnlyList<NoteSummary>> ReadSummariesAsync(IReadOnlyList<string> noteIds, CancellationToken cancellationToken = default);
}
