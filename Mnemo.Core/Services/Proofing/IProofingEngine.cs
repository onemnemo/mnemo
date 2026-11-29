using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Proofing;

namespace Mnemo.Core.Services.Proofing;

/// <summary>Tokenizing and sentence splitting happen inside the engine.</summary>
public interface IProofingEngine
{
    string Id { get; }

    IReadOnlyList<string> Languages { get; }

    bool IsReady(string language);

    /// <summary>Never true together with IsReady.</summary>
    bool HasFailed(string language);

    /// <summary>Offsets are UTF-16 code unit indices.</summary>
    ValueTask<IReadOnlyList<ProofingIssue>> CheckAsync(string language, string text, CancellationToken ct);

    /// <summary>Kept apart from CheckAsync because suggesting costs far more than checking.</summary>
    ValueTask<IReadOnlyList<ProofingFix>> SuggestAsync(string language, ProofingIssue issue, string text, CancellationToken ct);

    /// <summary>The highest priority wins and the first registered engine wins a tie.</summary>
    int Priority(string language) => 0;

    string SourceOf(string language) => ProofingLanguageSource.Bundled;

    void Evict(string language)
    {
    }
}
