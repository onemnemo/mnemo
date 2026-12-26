using System;
using System.Collections.Generic;
using Mnemo.Core.Enums;

namespace Mnemo.Core.Models;

/// <summary>Read by the payload that owns each key and by any payload that narrows to the same selection.</summary>
public static class MnemoPayloadOptionKeys
{
    /// <summary>Absent means every note.</summary>
    public const string NoteIds = "notes.noteIds";

    /// <summary>The notes inside must also be listed in NoteIds. Ignored when NoteIds is absent.</summary>
    public const string FolderIds = "notes.folderIds";

    /// <summary>Absent means each keeps the parent it was exported with.</summary>
    public const string TargetFolderId = "notes.targetFolderId";

    /// <summary>Absent means every deck.</summary>
    public const string DeckIds = "flashcards.deckIds";

    /// <summary>Ignored when DeckIds is absent.</summary>
    public const string DeckFolderIds = "flashcards.folderIds";

    /// <summary>Absent means every map.</summary>
    public const string MapIds = "mindmaps.mapIds";

    /// <summary>Ignored when MapIds is absent.</summary>
    public const string MapFolderIds = "mindmaps.folderIds";

    public const string DeckTargetFolderId = "flashcards.targetFolderId";

    public const string MapTargetFolderId = "mindmaps.targetFolderId";
}

/// <summary>ItemIds already holds every item inside FolderIds. It is never empty. An empty selection would read as the whole library.</summary>
public sealed record PackageSelection(IReadOnlyCollection<string> ItemIds, IReadOnlyCollection<string> FolderIds);

public static class MnemoIdKinds
{
    public const string Notes = "notes";
    public const string FlashcardDecks = "flashcards.decks";
    public const string FlashcardCards = "flashcards.cards";

    /// <summary>
    /// Every database the notes payload chose an id for, also when it kept its own. A database that is not listed was
    /// not imported with its note and is left out.
    /// </summary>
    public const string Databases = "databases";

    public static IReadOnlyDictionary<string, string> Of(
        IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>> remapped, string kind) =>
        remapped.TryGetValue(kind, out var ids) ? ids : Empty;

    private static readonly IReadOnlyDictionary<string, string> Empty = new Dictionary<string, string>();
}

public sealed class MnemoPackageExportOptions
{
    public IReadOnlyCollection<string>? PayloadTypes { get; set; }

    public string? PackageKind { get; set; }

    public string Kind { get; set; } = MnemoPackageKinds.Export;

    public string? AppVersion { get; set; }

    public Dictionary<string, object?> PayloadOptions { get; set; } = new(StringComparer.OrdinalIgnoreCase);
}

public sealed class MnemoPackageImportOptions
{
    public bool PreviewOnly { get; set; }

    public ImportConflictPolicy ConflictPolicy { get; set; } = ImportConflictPolicy.KeepBoth;

    public bool StrictUnknownPayloads { get; set; }

    public IReadOnlyCollection<string>? PayloadTypes { get; set; }

    public Dictionary<string, object?> PayloadOptions { get; set; } = new(StringComparer.OrdinalIgnoreCase);
}

public sealed class MnemoPackageResult
{
    public bool Success { get; set; } = true;

    public MnemoPackageManifest? Manifest { get; set; }

    public Dictionary<string, int> ImportedCountsByPayload { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    public Dictionary<string, int> DuplicatedCountsByPayload { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    public Dictionary<string, int> SkippedCountsByPayload { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    public List<TransferWarning> Warnings { get; set; } = new();

    public string? ErrorMessage { get; set; }
}

public sealed class MnemoPayloadExportData
{
    public int ItemCount { get; set; }

    public int SchemaVersion { get; set; } = 1;

    public Dictionary<string, byte[]> Files { get; set; } = new(StringComparer.OrdinalIgnoreCase);
}

public sealed class MnemoPayloadImportResult
{
    public int ImportedCount { get; set; }

    public int DuplicatedCount { get; set; }

    public int SkippedCount { get; set; }

    /// <summary>Notes and databases include every successful import. Other kinds list only changed ids.</summary>
    public Dictionary<string, Dictionary<string, string>> RemappedIds { get; } = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>A no-op when they match.</summary>
    public void Remap(string kind, string from, string to)
    {
        if (!string.Equals(from, to, StringComparison.Ordinal))
            RecordImportedId(kind, from, to);
    }

    /// <summary>Records a saved item even when it kept its id, so dependent payloads can exclude skipped items.</summary>
    public void RecordImportedId(string kind, string from, string to)
    {
        if (!RemappedIds.TryGetValue(kind, out var ids))
            RemappedIds[kind] = ids = new Dictionary<string, string>(StringComparer.Ordinal);
        ids[from] = to;
    }

    public List<TransferWarning> Warnings { get; set; } = new();
}

public sealed class MnemoPayloadExportContext
{
    public required MnemoPackageExportOptions Options { get; init; }
}

public sealed class MnemoPayloadImportContext
{
    public required MnemoPackageEntry Entry { get; init; }

    public required MnemoPackageImportOptions Options { get; init; }

    public required IReadOnlyDictionary<string, byte[]> Files { get; init; }

    /// <summary>A package written before kinds existed declares neither. This default matches it.</summary>
    public MnemoPackageManifest Manifest { get; init; } = new();

    /// <remarks>Maps package ids to stored ids from earlier payloads.</remarks>
    public IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>> RemappedIds { get; init; }
        = new Dictionary<string, IReadOnlyDictionary<string, string>>(StringComparer.OrdinalIgnoreCase);
}
