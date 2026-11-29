using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;

namespace Mnemo.Core.Services;

/// <summary>Separate so a payload with nothing to compare does not offer this.</summary>
public interface IMnemoPayloadInspector
{
    /// <summary>Must not write.</summary>
    Task<MnemoPayloadEvidence> InspectAsync(
        MnemoPayloadImportContext context,
        CancellationToken cancellationToken = default);
}
