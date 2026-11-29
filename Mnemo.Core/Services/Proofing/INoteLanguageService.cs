using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Proofing;

namespace Mnemo.Core.Services.Proofing;

public interface INoteLanguageService
{
    int MaxNotes { get; }

    Task<NoteLanguageEntry?> GetAsync(string noteId, CancellationToken ct);

    /// <summary>A note that already has an entry can always be rewritten.</summary>
    Task<bool> SetAsync(string noteId, NoteLanguageEntry entry, CancellationToken ct);

    Task ClearAsync(string noteId, CancellationToken ct);

    /// <summary>A note left with no language goes back to following settings.</summary>
    Task RemoveLanguageAsync(string language, CancellationToken ct);

    Task<IReadOnlyDictionary<string, NoteLanguageEntry>> GetAllAsync(CancellationToken ct);
}
