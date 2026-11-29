using Mnemo.Core.Models;

namespace Mnemo.Host.Contracts;

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
/// <param name="SupportsConflictPolicy">Whether importing reads the conflict policy. False for formats with no ids to collide on.</param>
public sealed record TransferFormatDto(
    string FormatId,
    string DisplayName,
    IReadOnlyList<string> Extensions,
    bool SupportsImport,
    bool SupportsExport,
    bool SupportsConflictPolicy)
{
    public static TransferFormatDto FromModel(ImportExportCapability model)
        => new(
            model.FormatId,
            model.DisplayName,
            model.Extensions,
            model.SupportsImport,
            model.SupportsExport,
            model.SupportsConflictPolicy);
}

/// <summary>Upload and preview share one response because adapters can only preview files on disk.</summary>
/// <param name="CardCount">Null when the preview cannot be trusted. Only the Anki adapter reads the file to answer.</param>
/// <param name="Evidence">Null for every format that reads no manifest.</param>
public sealed record TransferUploadDto(
    string UploadId,
    string FileName,
    long SizeBytes,
    string FormatId,
    string FormatName,
    bool CanImport,
    int? CardCount,
    IReadOnlyList<TransferWarningDto> Warnings,
    PackageEvidenceDto? Evidence = null);

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
/// <param name="FromThisCollection">Informs the reader and decides nothing.</param>
public sealed record PackageEvidenceDto(
    string Kind,
    string? CollectionId,
    bool FromThisCollection,
    DateTimeOffset? CreatedAtUtc,
    string? CreatedByAppVersion,
    bool CanRead,
    IReadOnlyList<PayloadEvidenceDto> Payloads)
{
    public static PackageEvidenceDto FromModel(MnemoPackageEvidence model) => new(
        model.Kind,
        model.CollectionId,
        model.FromThisCollection,
        model.CreatedAtUtc,
        model.CreatedByAppVersion,
        model.CanRead,
        model.Payloads.Select(PayloadEvidenceDto.FromModel).ToList());
}

/// <param name="ReplaceWouldDiscard">User-visible content a replace would destroy. For flashcards this is a card count.</param>
public sealed record PayloadEvidenceDto(
    string PayloadType,
    int PayloadVersion,
    int SupportedPayloadVersion,
    bool CanRead,
    int InPackage,
    int AlreadyHere,
    int NewHere,
    int MissingFromPackage,
    int ReplaceWouldDiscard)
{
    public static PayloadEvidenceDto FromModel(MnemoPayloadEvidence model) => new(
        model.PayloadType,
        model.PayloadVersion,
        model.SupportedPayloadVersion,
        model.CanRead,
        model.InPackage,
        model.AlreadyHere,
        model.NewHere,
        model.MissingFromPackage,
        model.ReplaceWouldDiscard);
}

/// <param name="ConflictPolicy">Only <c>.mnemo</c> reads it because CSV and Anki have no ids. Default is <c>KeepBoth</c>.</param>
public sealed record TransferImportDto(IReadOnlyList<string> UploadIds, string? ConflictPolicy, string? TargetFolderId = null);

/// <summary>Per-file errors are collected so one bad file does not discard the rest.</summary>
/// <param name="ImportedCards">Cards gained across the batch. Every adapter counts them the same way.</param>
public sealed record TransferImportResultDto(
    int SucceededFiles,
    int FailedFiles,
    int ImportedCards,
    IReadOnlyList<TransferWarningDto> Warnings,
    IReadOnlyList<TransferWarningDto> Errors);

/// <summary>DeckIds is always explicit since an empty selection would mean the whole library.</summary>
/// <param name="Kind"><c>backup</c> is the whole collection and <c>export</c> is a chosen part. Null lets the adapter decide.</param>
/// <param name="FolderIds">Folders are exported whole with their decks and subfolders.</param>
public sealed record TransferExportDto(
    string FormatId,
    IReadOnlyList<string> DeckIds,
    string? Kind = null,
    string? Grant = null,
    IReadOnlyList<string>? FolderIds = null);
