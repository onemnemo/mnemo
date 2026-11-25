using System.IO;

namespace Mnemo.Core.Models.Proofing;

/// <summary>One file a person handed over as part of a dictionary.</summary>
public sealed record ProofingDictionaryUpload(string FileName, Stream Content);

/// <summary>Why a dictionary import was refused.</summary>
public static class ProofingDictionaryError
{
    /// <summary>The files are not one affix and one word list, the language cannot be read from the name, or Hunspell cannot load them.</summary>
    public const string Unreadable = "proofing_dictionary_unreadable";

    /// <summary>A file is larger than the limit.</summary>
    public const string TooLarge = "proofing_dictionary_too_large";

    /// <summary>The language is already served by Windows or by a bundled dictionary.</summary>
    public const string Exists = "proofing_dictionary_exists";

    /// <summary>The dictionary folder could not be moved, usually because another program has a file in it open.</summary>
    public const string Busy = "proofing_dictionary_busy";
}

/// <summary>The outcome of an import: the language it added, or the reason nothing was kept.</summary>
public sealed record ProofingDictionaryImportResult(ProofingLanguageStatus? Language, string? Error);

/// <summary>The outcome of a removal. <paramref name="Removed"/> is false when no imported dictionary has the language, and <paramref name="Error"/> is set when the folder could not be moved.</summary>
public sealed record ProofingDictionaryDeleteResult(bool Removed, string? Error = null);
