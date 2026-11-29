using System.Collections.Generic;

namespace Mnemo.Core.Models.Proofing;

public static class ProofingLanguageSource
{
    public const string System = "system";

    public const string Bundled = "bundled";

    public const string Imported = "imported";
}

public static class ProofingLanguageState
{
    public const string Ready = "ready";

    public const string Loading = "loading";

    /// <summary>Stays broken for the life of the process. Polling does not reread the files.</summary>
    public const string Broken = "broken";
}

/// <param name="Name">Used by a client whose bundle has no entry for the language.</param>
/// <param name="Installed">Always true. Every listed language can be checked.</param>
/// <param name="Revision">Changes when an imported dictionary is replaced.</param>
public sealed record ProofingLanguageStatus(
    string Id,
    string Name,
    string Region,
    bool Installed,
    bool Bundled,
    string Source,
    string State,
    bool Removable,
    string Revision);

/// <param name="Enabled">For display only. The check routes answer regardless.</param>
/// <param name="Active">Empty when all are off.</param>
public sealed record ProofingStatus(
    bool Enabled,
    IReadOnlyList<string> Active,
    IReadOnlyList<ProofingLanguageStatus> Languages,
    int PersonalWordCount,
    NoteProofing? Note);
