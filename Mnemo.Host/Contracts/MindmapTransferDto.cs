namespace Mnemo.Host.Contracts;

/// <summary>
/// A staged mindmap upload and what reading it turned up. Upload and preview are one response for
/// the same reason the note and flashcard sides are: an adapter can only preview a file already on
/// disk, so splitting them would buy a round trip that tells the client nothing new.
/// </summary>
/// <param name="MapCount">
/// Maps the file is expected to yield, read from the package manifest. Null only when the preview
/// could not read the file at all.
/// </param>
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

/// <summary>
/// Import body. Several uploads run as one batch so the client reports a single outcome for what the
/// user experienced as one action.
/// </summary>
/// <param name="ConflictPolicy">
/// <c>KeepBoth</c> (default), <c>Skip</c> or <c>Replace</c>. Maps collide by id.
/// </param>
/// <remarks>
/// <c>TargetFolderId</c> is the folder the import lands in: the package's top-level folders and loose
/// maps go under it, and nothing already in the library moves. Refused as <c>unknown_folder</c> when no
/// folder carries the id.
/// </remarks>
public sealed record MindmapTransferImportDto(
    IReadOnlyList<string> UploadIds,
    string? ConflictPolicy,
    string? TargetFolderId = null);

/// <summary>
/// What a batch import did. Per-file errors are collected rather than thrown so one unreadable file
/// in a batch does not discard the ones that imported.
/// </summary>
public sealed record MindmapTransferImportResultDto(
    int SucceededFiles,
    int FailedFiles,
    int ImportedMaps,
    IReadOnlyList<TransferWarningDto> Warnings,
    IReadOnlyList<TransferWarningDto> Errors);

/// <summary>
/// Export body. <paramref name="MapIds"/> is always explicit: the package adapter reads an empty
/// selection as "export every map", which is not a thing any caller here means.
/// </summary>
/// <param name="Grant">
/// The token a save chooser minted for the destination this file is going to. Omitted when there
/// is nowhere to choose, and then the file comes back in the response instead.
/// </param>
/// <param name="FolderIds">
/// Folders exported whole: every map under them and their subfolder structure, empty subfolders
/// included. Refused as <c>unknown_folder</c> when an id names no folder.
/// </param>
public sealed record MindmapTransferExportDto(
    string FormatId,
    IReadOnlyList<string> MapIds,
    string? Grant = null,
    IReadOnlyList<string>? FolderIds = null);
