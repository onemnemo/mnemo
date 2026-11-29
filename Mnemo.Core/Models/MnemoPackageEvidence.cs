using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models;

/// <remarks>Ids inform this but never decide it alone. The person reads the counts and makes the choice.</remarks>
public sealed class MnemoPackageEvidence
{
    public string Kind { get; set; } = MnemoPackageKinds.Export;

    public string? CollectionId { get; set; }

    public bool FromThisCollection { get; set; }

    public DateTimeOffset? CreatedAtUtc { get; set; }

    public string? CreatedByAppVersion { get; set; }

    /// <summary>False means a newer version wrote the file. Importing it would drop whatever this build cannot see.</summary>
    public bool CanRead { get; set; } = true;

    public List<MnemoPayloadEvidence> Payloads { get; set; } = new();
}

public sealed class MnemoPayloadEvidence
{
    public string PayloadType { get; set; } = string.Empty;

    public int PayloadVersion { get; set; }

    public int SupportedPayloadVersion { get; set; }

    /// <summary>False leaves every count below at zero.</summary>
    public bool CanRead { get; set; } = true;

    /// <summary>For flashcards this is a deck count.</summary>
    public int InPackage { get; set; }

    public int AlreadyHere { get; set; }

    public int NewHere { get; set; }

    /// <summary>A restore leaves these alone.</summary>
    public int MissingFromPackage { get; set; }

    /// <summary>For flashcards this is a card count.</summary>
    public int ReplaceWouldDiscard { get; set; }
}
