namespace Mnemo.Host.Contracts;

/// <summary>Upload and preview share one response because adapters can only preview files on disk.</summary>
/// <param name="MapCount">Null when the file could not be read.</param>
public sealed record MindmapTransferUploadDto(
    string UploadId,
    string FileName,
    long SizeBytes,
    string FormatId,
    string FormatName,
    bool CanImport,
    int? MapCount,
    IReadOnlyList<TransferWarningDto> Warnings,
    PackageEvidenceDto? Evidence = null);

/// <summary>Several uploads run as one batch with one outcome.</summary>
/// <param name="ConflictPolicy">Maps collide by id. Default is <c>KeepBoth</c> and the others are <c>Skip</c> and <c>Replace</c>.</param>
/// <remarks><c>TargetFolderId</c> is refused as <c>unknown_folder</c> when no folder has the id.</remarks>
public sealed record MindmapTransferImportDto(
    IReadOnlyList<string> UploadIds,
    string? ConflictPolicy,
    string? TargetFolderId = null);

/// <summary>Per-file errors are collected rather than thrown so one bad file does not discard the rest.</summary>
public sealed record MindmapTransferImportResultDto(
    int SucceededFiles,
    int FailedFiles,
    int ImportedMaps,
    IReadOnlyList<TransferWarningDto> Warnings,
    IReadOnlyList<TransferWarningDto> Errors);

/// <summary>MapIds is always explicit because an empty selection would export every map.</summary>
/// <param name="Grant">Omitted when there is nowhere to choose so the file comes back in the response.</param>
/// <param name="FolderIds">Folders are exported whole. Empty subfolders are included.</param>
public sealed record MindmapTransferExportDto(
    string FormatId,
    IReadOnlyList<string> MapIds,
    string? Grant = null,
    IReadOnlyList<string>? FolderIds = null);
