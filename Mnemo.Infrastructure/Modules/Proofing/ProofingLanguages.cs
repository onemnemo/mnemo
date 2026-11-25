using System.Collections.Generic;
using Mnemo.Core.Services.Proofing;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>
/// The one place a list of language tags is put into the form the rest of the system compares.
/// <para>
/// The registry matches a tag without regard to case, so <c>en-us</c> and <c>en-US</c> both name the
/// same language, while every comparison above this layer is exact: the client matches an id
/// against a status row with <c>===</c>, and the editor drops an answer whose language list is not
/// the one it asked for. A tag that reached storage in the caller's spelling would fail both. So
/// every list that crosses a boundary, stored, posted, hinted or echoed, comes through here first.
/// </para>
/// </summary>
public static class ProofingLanguages
{
    /// <summary>
    /// The registry's own spelling of each tag, in first-occurrence order, without duplicates. Tags
    /// no engine serves are dropped.
    /// </summary>
    public static IReadOnlyList<string> Canonical(IProofingEngineRegistry registry, IEnumerable<string?>? ids) =>
        registry.Canonical(ids);
}
