using System.Collections.Generic;

namespace Mnemo.Core.Models.Proofing;

/// <summary>The licence a dictionary is redistributed under, and where to read it.</summary>
public sealed record ProofingLicense(string Name, string Url);

/// <summary>Where the words for a language come from.</summary>
public static class ProofingLanguageSource
{
    /// <summary>The operating system's spell checker.</summary>
    public const string System = "system";

    /// <summary>A dictionary that ships with the application.</summary>
    public const string Bundled = "bundled";

    /// <summary>A dictionary the person added from their own files.</summary>
    public const string Imported = "imported";
}

/// <summary>How ready a language is to answer a check.</summary>
public static class ProofingLanguageState
{
    /// <summary>Loaded, and a check for it answers immediately.</summary>
    public const string Ready = "ready";

    /// <summary>Wanted by the person or a note, and the word list is still being read.</summary>
    public const string Loading = "loading";

    /// <summary>
    /// The language could not be read. Stands for the life of the process so status polling does
    /// not keep reading the same broken files.
    /// </summary>
    public const string Broken = "broken";
}

/// <summary>One language a check can run in.</summary>
/// <param name="Name">The English name, so a client whose bundle has no entry for this language
/// still has a word to print.</param>
/// <param name="Installed">Always true. Every listed language can be checked.</param>
/// <param name="Source">One of the constants on <see cref="ProofingLanguageSource"/>, naming the engine that serves it.</param>
/// <param name="State">One of the constants on <see cref="ProofingLanguageState"/>. A language nothing has asked for is ready.</param>
/// <param name="Removable">True for an imported dictionary, which the person can delete.</param>
/// <param name="Revision">Changes when an imported dictionary is replaced, so a client can drop work done against the old one.</param>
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

/// <summary>
/// Everything a client needs to decide whether to proof, and in which languages.
/// </summary>
/// <param name="Enabled">
/// The user's master switch, reported so a client can show it. It is advisory: the editor reads the
/// setting itself and stops asking when it is off, and the check and suggest routes answer whatever
/// they are asked regardless.
/// </param>
/// <param name="Active">
/// The ordered set of languages the host will use, first one suggesting first, and empty when the
/// user has switched them all off. Resolved here rather than read from settings by the client,
/// because a profile that has never chosen falls back through an older single choice, the older
/// editor setting and a bundled default, and only the host can see all three.
/// </param>
/// <param name="Note">
/// What the note that was asked about is checked in, or null when no note was named.
/// </param>
public sealed record ProofingStatus(
    bool Enabled,
    IReadOnlyList<string> Active,
    IReadOnlyList<ProofingLanguageStatus> Languages,
    int PersonalWordCount,
    NoteProofing? Note);
