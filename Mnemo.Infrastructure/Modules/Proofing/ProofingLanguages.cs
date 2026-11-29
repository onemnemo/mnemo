using System.Collections.Generic;
using Mnemo.Core.Services.Proofing;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>The client and editor compare tags exactly so every stored or echoed list must come through here.</summary>
public static class ProofingLanguages
{
    public static IReadOnlyList<string> Canonical(IProofingEngineRegistry registry, IEnumerable<string?>? ids) =>
        registry.Canonical(ids);
}
