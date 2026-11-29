using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;

namespace Mnemo.Core.Services;

public interface IMnemoPayloadHandler
{
    string PayloadType { get; }

    /// <summary>Payloads that must import first. This one refers to their ids.</summary>
    IReadOnlyCollection<string> ImportsAfter => Array.Empty<string>();

    Task<MnemoPayloadExportData> ExportAsync(MnemoPayloadExportContext context, CancellationToken cancellationToken = default);

    Task<MnemoPayloadImportResult> ImportAsync(MnemoPayloadImportContext context, CancellationToken cancellationToken = default);
}
