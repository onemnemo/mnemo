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

    /// <summary>
    /// The order that puts a new note last in the folder. A null or empty folder is the root. Notes in the trash are
    /// not counted.
    /// </summary>
    Task<int> NextOrderAsync(string? folderId, CancellationToken cancellationToken = default);
}
