namespace Mnemo.Core.Services;

/// <summary>Folder routes and the trash stay closed until this reports ready. A half migrated profile would show every item at the root.</summary>
public interface ILibraryMigrator
{
    /// <summary>A failed run leaves the old layout untouched and the next start retries.</summary>
    bool IsReady { get; }

    string? FailureMessage { get; }

    string? SnapshotPath { get; }

    Task MigrateAsync(CancellationToken cancellationToken = default);
}
