using System;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Notes;

namespace Mnemo.Core.Services;

/// <summary>
/// Remembers the header last used when exporting each note, in the profile and never in the note,
/// so the note's content, sync and backup shape stay as they are.
/// </summary>
public interface INotePdfHeaderStore
{
    /// <summary>The header last used for this note, or <see cref="NotePdfHeader.Empty"/> when it was never exported.</summary>
    Task<NotePdfHeader> GetAsync(string noteId, CancellationToken ct = default);

    /// <summary>Remembers the cleaned header. An empty header removes the entry.</summary>
    Task<NotePdfHeader> SetAsync(string noteId, NotePdfHeader header, CancellationToken ct = default);

    /// <summary>Drops the entries of notes that no longer exist, as told by <paramref name="exists"/>.</summary>
    Task PruneAsync(Func<string, Task<bool>> exists, CancellationToken ct = default);
}
