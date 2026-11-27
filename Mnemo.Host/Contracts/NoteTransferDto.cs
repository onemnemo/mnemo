namespace Mnemo.Host.Contracts;

/// <summary>
/// A staged note upload and what reading it turned up. Upload and preview are one response for the
/// same reason the flashcard side is: the adapters can only preview a file already on disk, so
/// splitting them would buy a round trip that tells the client nothing new.
/// </summary>
/// <param name="NoteCount">
/// Notes the file is expected to yield. Unlike the flashcard formats, both note formats report a
/// count worth trusting: a package reads its manifest, and a markdown file always maps to exactly
/// one note by construction. Null only if a preview could not read the file at all.
/// </param>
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

/// <summary>
/// Import body. Several uploads run as one batch so the client reports a single outcome for what
/// the user experienced as one action.
/// </summary>
/// <param name="ConflictPolicy">
/// <c>KeepBoth</c> (default), <c>Skip</c> or <c>Replace</c>. A package collides by note id; a
/// markdown file, carrying no id, collides by title.
/// </param>
/// <param name="TargetFolderId">
/// Folder the import lands in, so importing while a folder is open files the notes there rather
/// than at the root. A package keeps its own folder structure and hangs it under this folder;
/// anything that already exists stays where it is. Refused as <c>unknown_folder</c> when no folder
/// carries the id.
/// </param>
/// <param name="FolderPaths">
/// Path of each upload inside a picked folder, by upload id. Created under the target.
/// </param>
public sealed record NoteTransferImportDto(
    IReadOnlyList<string> UploadIds,
    string? ConflictPolicy,
    string? TargetFolderId,
    IReadOnlyDictionary<string, string>? FolderPaths = null);

/// <summary>
/// What a batch import did. Per-file errors are collected rather than thrown so one unreadable file
/// in a batch does not discard the ones that imported. <c>OpenNoteId</c> is set only when the batch
/// created exactly one new note.
/// </summary>
public sealed record NoteTransferImportResultDto(
    int SucceededFiles,
    int FailedFiles,
    int ImportedNotes,
    IReadOnlyList<TransferWarningDto> Warnings,
    IReadOnlyList<TransferWarningDto> Errors,
    string? OpenNoteId = null);

/// <summary>
/// Export body. The selection is always explicit: the package adapter reads an empty one as "export
/// every note", which is not a thing any caller here means. Markdown exports a single note only, so a
/// markdown request with anything other than one note id and no folders is rejected.
/// </summary>
/// <param name="Grant">
/// The token a save chooser minted for the destination this file is going to. Omitted when there
/// is nowhere to choose, and then the file comes back in the response instead.
/// </param>
/// <param name="FolderIds">
/// Folders exported whole: every note under them and their subfolder structure, empty subfolders
/// included. Refused as <c>unknown_folder</c> when an id names no folder.
/// </param>
public sealed record NoteTransferExportDto(
    string FormatId,
    IReadOnlyList<string> NoteIds,
    string? Grant = null,
    IReadOnlyList<string>? FolderIds = null);
