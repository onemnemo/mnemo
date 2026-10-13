namespace Mnemo.Core.Services;

/// <summary>What a committed note write did, as far as a view that is open on it is concerned.</summary>
public enum NoteChangeKind
{
    /// <summary>The body moved: a commit, a create or a restore of content.</summary>
    Content,

    /// <summary>Only the title, filing, tags or other metadata moved.</summary>
    Metadata,

    /// <summary>The note left the library, by a hard delete or into the trash.</summary>
    Deleted,

    /// <summary>The set of notes or folders changed with no single note to name.</summary>
    Library,
}

/// <summary>A committed note write; NoteId is null for folder and trash changes, Ver is 0 when none applies.</summary>
public sealed record NoteChange(string? NoteId, long Ver, NoteChangeKind Kind, string? Origin);
