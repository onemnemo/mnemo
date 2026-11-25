using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Proofing;

namespace Mnemo.Core.Services.Proofing;

/// <summary>Adds and removes the Hunspell dictionaries a person brings from their own files.</summary>
public interface IProofingDictionaryManager
{
    /// <summary>Largest file an import accepts, in bytes.</summary>
    long MaxFileBytes { get; }

    /// <summary>
    /// Keeps one <c>.aff</c> and one <c>.dic</c> as a dictionary and adds its language to the
    /// active list. The language comes from the file name, so <c>nb_NO.dic</c> is <c>nb-NO</c>.
    /// Replaces a dictionary that was imported before. Nothing is kept when the result carries an
    /// error, and a language that Windows or a bundled dictionary already serves is refused.
    /// </summary>
    Task<ProofingDictionaryImportResult> ImportAsync(IReadOnlyList<ProofingDictionaryUpload> files, CancellationToken ct);

    /// <summary>
    /// Removes an imported dictionary, its language from the active list and from every note that
    /// names it. The result says when no imported dictionary has that language, or when the folder
    /// is in use and nothing was removed.
    /// </summary>
    Task<ProofingDictionaryDeleteResult> DeleteAsync(string language, CancellationToken ct);
}
