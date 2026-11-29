using System.Threading;
using System.Threading.Tasks;
using System.Collections.Generic;
using Mnemo.Core.Models;

namespace Mnemo.Core.Services;

public interface IContentFormatAdapter
{
    string ContentType { get; }

    string FormatId { get; }

    string DisplayName { get; }

    IReadOnlyList<string> Extensions { get; }

    bool SupportsImport { get; }

    bool SupportsExport { get; }

    /// <summary>Files without ids make every import new content.</summary>
    bool SupportsConflictPolicy => true;

    Task<ImportExportPreview> PreviewImportAsync(ImportExportRequest request, CancellationToken cancellationToken = default);

    Task<ImportExportResult> ImportAsync(ImportExportRequest request, CancellationToken cancellationToken = default);

    Task<ImportExportResult> ExportAsync(ImportExportRequest request, CancellationToken cancellationToken = default);
}
