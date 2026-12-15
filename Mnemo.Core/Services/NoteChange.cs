namespace Mnemo.Core.Services;

/// <summary>What a committed note write changed.</summary>
public enum NoteChangeKind
{
    /// <summary>The body changed by a commit, a create or a restore.</summary>
    Content,

    /// <summary>Only the title, folder, tags or other metadata changed.</summary>
    Metadata,

    /// <summary>The note was deleted or went to the trash.</summary>
    Deleted,

    /// <summary>The set of notes or folders changed with no single note to name.</summary>
    Library,
}

/// <summary>A committed note write. NoteId is null for folder and trash changes. Ver is 0 when there is
/// none.</summary>
public sealed record NoteChange(string? NoteId, long Ver, NoteChangeKind Kind, string? Origin);
