using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Proofing;

namespace Mnemo.Core.Services.Proofing;

/// <summary>Matching ignores case and Unicode composition form.</summary>
public interface IPersonalDictionaryService
{
    int MaxWords { get; }

    Task<IReadOnlyList<PersonalWord>> ListAsync(CancellationToken ct);

    Task<PersonalWordAddResult> AddAsync(string word, string? language, CancellationToken ct);

    /// <summary>A word for all languages and the same word for one language are separate entries.</summary>
    Task RemoveAsync(string word, string? language, CancellationToken ct);

    /// <summary>Read once per check and not once per flagged word.</summary>
    Task<PersonalWordLookup> LookupAsync(CancellationToken ct);
}
