using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace Mnemo.Core.Services.Proofing;

public interface INoteIgnoreService
{
    int MaxWordsPerNote { get; }

    Task<IReadOnlyList<string>> ListAsync(string noteId, CancellationToken ct);

    /// <summary>Returns false at the limit unless the word is already there. Matching ignores case.</summary>
    Task<bool> AddAsync(string noteId, string word, CancellationToken ct);

    Task RemoveAsync(string noteId, string word, CancellationToken ct);

    Task<IReadOnlyDictionary<string, IReadOnlyList<string>>> GetAllAsync(CancellationToken ct);
}
