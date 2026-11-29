using Mnemo.Core.Models;

namespace Mnemo.Host.Contracts;

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
public sealed record TransferWarningDto(string Key, IReadOnlyDictionary<string, string> Params)
{
    private static readonly IReadOnlyDictionary<string, string> EmptyParams =
        new Dictionary<string, string>(StringComparer.Ordinal);

    [System.Text.Json.Serialization.JsonIgnore]
    public string? Detail { get; init; }

    public string? OneKey { get; init; }

    public int? Count { get; init; }

    /// <summary>"warning" or "info".</summary>
    public string Severity { get; init; } = SeverityWarning;

    public const string SeverityWarning = "warning";
    public const string SeverityInfo = "info";

    public static TransferWarningDto FromModel(TransferWarning model) =>
        new(model.Key, model.Params)
        {
            OneKey = model.OneKey,
            Count = model.Count,
            Detail = model.Detail,
            Severity = model.Severity == TransferWarningSeverity.Info ? SeverityInfo : SeverityWarning
        };

    /// <summary>The three transfer endpoints share it so the key stays the same.</summary>
    public static TransferWarningDto UploadPreviewFailed(string? errorMessage) =>
        errorMessage is { } message
            ? new TransferWarningDto("UploadPreviewFailed", new Dictionary<string, string>(StringComparer.Ordinal) { ["error"] = TransferReason.Unknown }) { Detail = message }
            : new TransferWarningDto("UploadPreviewUnavailable", EmptyParams);

    /// <summary>A batch result can name the upload without putting the name into English prose.</summary>
    public TransferWarningDto WithFileName(string fileName)
    {
        var merged = new Dictionary<string, string>(Params, StringComparer.Ordinal)
        {
            ["fileName"] = fileName
        };
        return this with { Params = merged };
    }
}
