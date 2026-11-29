using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;

namespace Mnemo.Core.Services;

public interface IMnemoPackageService
{
    Task<Result<MnemoPackageManifest>> ExportAsync(
        string outputFilePath,
        MnemoPackageExportOptions options,
        CancellationToken cancellationToken = default);

    Task<Result<MnemoPackageResult>> ImportAsync(
        string packageFilePath,
        MnemoPackageImportOptions options,
        CancellationToken cancellationToken = default);

    Task<Result<ImportExportPreview>> PreviewAsync(
        string packageFilePath,
        CancellationToken cancellationToken = default);

    /// <summary>Payloads whose handler cannot compare are left out.</summary>
    Task<Result<MnemoPackageEvidence>> InspectAsync(
        string packageFilePath,
        CancellationToken cancellationToken = default);
}
