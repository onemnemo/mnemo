using System.IO;

namespace Mnemo.Core.Models.Proofing;

public sealed record ProofingDictionaryUpload(string FileName, Stream Content);

public static class ProofingDictionaryError
{
    public const string Unreadable = "proofing_dictionary_unreadable";

    public const string TooLarge = "proofing_dictionary_too_large";

    public const string Exists = "proofing_dictionary_exists";

    /// <summary>Usually because another program has a file in the folder open.</summary>
    public const string Busy = "proofing_dictionary_busy";
}

public sealed record ProofingDictionaryImportResult(ProofingLanguageStatus? Language, string? Error);


public sealed record ProofingDictionaryDeleteResult(bool Removed, string? Error = null);
