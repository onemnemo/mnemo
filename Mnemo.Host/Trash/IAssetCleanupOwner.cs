namespace Mnemo.Host.Trash;

public enum AssetCleanupOutcome
{
    Deleted = 0,

    /// <summary>Live or trashed content still points at the file.</summary>
    StillReferenced = 1,

    Missing = 2,

    Deferred = 3
}

/// <summary>The reference check includes trashed content so a restored note never points at a missing file.</summary>
public interface IAssetCleanupOwner
{
    string Owner { get; }

    /// <summary>A job for an owner that is still starting waits for a later pass rather than failing.</summary>
    bool IsReady { get; }

    Task<AssetCleanupOutcome> DeleteIfUnreferencedAsync(string path, CancellationToken cancellationToken = default);
}
