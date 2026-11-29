using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Proofing;

namespace Mnemo.Core.Services.Proofing;

public interface IProofingDictionaryManager
{
    long MaxFileBytes { get; }

    /// <summary>The language comes from the file name. nb_NO.dic is nb-NO. A language that Windows or a bundled dictionary already serves is refused.</summary>
    Task<ProofingDictionaryImportResult> ImportAsync(IReadOnlyList<ProofingDictionaryUpload> files, CancellationToken ct);

    /// <summary>Also removes the language from every note that names it.</summary>
    Task<ProofingDictionaryDeleteResult> DeleteAsync(string language, CancellationToken ct);
}
