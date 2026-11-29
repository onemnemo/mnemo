using System.Collections.Generic;

namespace Mnemo.Core.Services.Proofing;

/// <summary>Several engines can serve one language and their issues are merged.</summary>
public interface IProofingEngineRegistry
{
    IReadOnlyList<IProofingEngine> Engines { get; }

    IReadOnlyList<IProofingEngine> EnginesFor(string language);

    IReadOnlyList<string> Languages { get; }

    string? Find(string? id);

    IReadOnlyList<string> Canonical(IEnumerable<string?>? ids);
}
