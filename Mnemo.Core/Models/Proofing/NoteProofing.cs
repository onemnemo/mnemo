using System.Collections.Generic;

namespace Mnemo.Core.Models.Proofing;

public static class NoteProofingMode
{
    /// <summary>Nothing is stored for the note.</summary>
    public const string Default = "default";

    public const string Custom = "custom";

    public const string Off = "off";
}

/// <summary>Only Custom and Off are stored. A note that follows the defaults has no entry.</summary>
public sealed record NoteLanguageEntry(string Mode, IReadOnlyList<string> Languages);

/// <param name="Languages">Empty unless the mode is custom.</param>
/// <param name="Effective">Empty when the note is off.</param>
public sealed record NoteProofing(string Mode, IReadOnlyList<string> Languages, IReadOnlyList<string> Effective);
