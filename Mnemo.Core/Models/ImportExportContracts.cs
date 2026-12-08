using System.Collections.Generic;
using Mnemo.Core.Enums;

namespace Mnemo.Core.Models;

public static class ImportExportOptionKeys
{
    public const string ConflictPolicy = "ConflictPolicy";

    public const string TargetFolderId = "TargetFolderId";

    /// <summary>Where a file sat inside a picked folder, separated by <c>/</c>. Unset for a file picked on its own.</summary>
    public const string SourceFolder = "SourceFolder";

    /// <summary>The images uploaded with a picked folder.</summary>
    public const string VaultImages = "VaultImages";

    /// <summary>The adapter infers it from the selection when unset.</summary>
    public const string PackageKind = "PackageKind";

    public static ImportConflictPolicy GetConflictPolicy(IReadOnlyDictionary<string, object?> options)
    {
        if (options.TryGetValue(ConflictPolicy, out var value))
        {
            if (value is ImportConflictPolicy policy)
                return policy;
            if (value is string text && System.Enum.TryParse<ImportConflictPolicy>(text, ignoreCase: true, out var parsed))
                return parsed;
        }

        return ImportConflictPolicy.KeepBoth;
    }

    public static string? GetStringOption(IReadOnlyDictionary<string, object?> options, string key) =>
        options.TryGetValue(key, out var value) && value is string text && !string.IsNullOrWhiteSpace(text) ? text : null;
}

public sealed class ImportExportCapability
{
    public string ContentType { get; set; } = string.Empty;

    public string FormatId { get; set; } = string.Empty;

    public string DisplayName { get; set; } = string.Empty;

    public List<string> Extensions { get; set; } = new();

    public bool SupportsImport { get; set; }

    public bool SupportsExport { get; set; }

    /// <summary>False means every import is new content no matter what the caller asks for.</summary>
    public bool SupportsConflictPolicy { get; set; } = true;
}

public sealed class ImportExportRequest
{
    public string? ContentType { get; set; }

    public string? FormatId { get; set; }

    public required string FilePath { get; set; }

    public object? Payload { get; set; }

    public Dictionary<string, object?> Options { get; set; } = new(System.StringComparer.OrdinalIgnoreCase);
}

public sealed class ImportExportPreview
{
    public bool CanImport { get; set; }

    public string ContentType { get; set; } = string.Empty;

    public string FormatId { get; set; } = string.Empty;

    public Dictionary<string, int> DiscoveredCounts { get; set; } = new(System.StringComparer.OrdinalIgnoreCase);

    /// <summary>Null for a format that reads no manifest.</summary>
    public MnemoPackageEvidence? Evidence { get; set; }

    public List<TransferWarning> Warnings { get; set; } = new();
}

public sealed class ImportExportResult
{
    public bool Success { get; set; } = true;

    public string ContentType { get; set; } = string.Empty;

    public string FormatId { get; set; } = string.Empty;

    public Dictionary<string, int> ProcessedCounts { get; set; } = new(System.StringComparer.OrdinalIgnoreCase);

    public List<TransferWarning> Warnings { get; set; } = new();

    public string? ErrorMessage { get; set; }

    /// <summary>Translation key under TransferWarnings. Null when there is no wording for it.</summary>
    public string? ErrorKey { get; set; }
}
