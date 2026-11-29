using System;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Notes;

namespace Mnemo.Core.Services;

/// <summary>Stored in the profile and never in the note. Note content and sync and backup shapes stay as they are.</summary>
public interface INotePdfHeaderStore
{
    Task<NotePdfHeader> GetAsync(string noteId, CancellationToken ct = default);

    /// <summary>An empty header removes the entry.</summary>
    Task<NotePdfHeader> SetAsync(string noteId, NotePdfHeader header, CancellationToken ct = default);

    Task PruneAsync(Func<string, Task<bool>> exists, CancellationToken ct = default);
}
