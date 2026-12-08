namespace Mnemo.Host.Contracts;

/// <summary>Upload and preview share one response because adapters can only preview files on disk.</summary>
/// <param name="NoteCount">A markdown file yields one note. Null when the file could not be read.</param>
public sealed record NoteTransferUploadDto(
    string UploadId,
    string FileName,
    long SizeBytes,
    string FormatId,
    string FormatName,
    bool CanImport,
    int? NoteCount,
    IReadOnlyList<TransferWarningDto> Warnings,
    PackageEvidenceDto? Evidence = null);

public sealed record NoteTransferImageDto(string UploadId);

/// <summary>Several uploads run as one batch with one outcome.</summary>
/// <param name="ConflictPolicy">A package collides by note id and a markdown file by title. Default is <c>KeepBoth</c>.</param>
/// <param name="FolderPaths">Path of each upload inside a picked folder. Created under the target.</param>
/// <param name="Images">Staged image id to its path inside a picked folder. The client discards them after the last batch.</param>
public sealed record NoteTransferImportDto(
    IReadOnlyList<string> UploadIds,
    string? ConflictPolicy,
    string? TargetFolderId,
    IReadOnlyDictionary<string, string>? FolderPaths = null,
    IReadOnlyDictionary<string, string>? Images = null);

/// <summary>
/// Per-file errors are collected so one unreadable file does not discard the rest.
/// OpenNoteId is set only when the batch created exactly one new note.
/// </summary>
public sealed record NoteTransferImportResultDto(
    int SucceededFiles,
    int FailedFiles,
    int ImportedNotes,
    IReadOnlyList<TransferWarningDto> Warnings,
    IReadOnlyList<TransferWarningDto> Errors,
    string? OpenNoteId = null);

/// <summary>The selection is always explicit since an empty one would mean every note.</summary>
/// <param name="FolderIds">Folders are exported whole with their notes and subfolders.</param>
public sealed record NoteTransferExportDto(
    string FormatId,
    IReadOnlyList<string> NoteIds,
    string? Grant = null,
    IReadOnlyList<string>? FolderIds = null);
