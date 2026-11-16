namespace Mnemo.Core.Services;

/// <summary>
/// Moves the note, deck and mind map folders into the one shared tree. Folder routes and the trash
/// stay closed until this reports ready, because a half migrated profile would show every item at the root.
/// </summary>
public interface ILibraryMigrator
{
    /// <summary>
    /// True once the folders live in the shared tree. False before the migration runs and false if it
    /// ran and failed, in which case the old layout is untouched and the next start tries again.
    /// </summary>
    bool IsReady { get; }

    /// <summary>Why the last attempt failed, or null when it did not.</summary>
    string? FailureMessage { get; }

    /// <summary>The copy of the database taken before the migration changed anything, or null when none was needed.</summary>
    string? SnapshotPath { get; }

    /// <summary>Runs the migration if it has not completed. Safe to call repeatedly.</summary>
    Task MigrateAsync(CancellationToken cancellationToken = default);
}
