using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Proofing;

namespace Mnemo.Core.Services.Proofing;

public interface IProofingService
{
    /// <summary>Starts loading an installed language that has not been read yet.</summary>
    Task<ProofingStatus> GetStatusAsync(string? noteId, CancellationToken ct);

    /// <summary>An empty stored list means nothing is checked. Only a list never stored falls back.</summary>
    Task<IReadOnlyList<string>> ResolveActiveAsync(CancellationToken ct);

    /// <summary>A note with no stored choice follows the active set.</summary>
    Task<NoteProofing> ResolveForNoteAsync(string noteId, CancellationToken ct);

    bool IsInstalled(string language);

    /// <summary>Holds the same lock as AppendLanguageAsync. Returns null and stores nothing for an unknown language.</summary>
    Task<IReadOnlyList<string>?> SetLanguagesAsync(IReadOnlyList<string> requested, CancellationToken ct);

    Task AppendLanguageAsync(string language, CancellationToken ct);

    Task RemoveLanguageAsync(string language, CancellationToken ct);

    ProofingLanguageStatus? GetLanguage(string language);

    /// <remarks>A word is a mistake only when every answering language calls it one.</remarks>
    Task<IReadOnlyList<ProofingIssue>> CheckAsync(
        IReadOnlyList<string> languages,
        string? noteId,
        string text,
        CancellationToken ct);

    /// <summary>Merges at most eight fixes and drops duplicates.</summary>
    Task<IReadOnlyList<ProofingFix>> SuggestAsync(
        IReadOnlyList<string> languages,
        string text,
        int start,
        int end,
        string? ruleId,
        CancellationToken ct);
}
