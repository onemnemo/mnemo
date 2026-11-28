namespace Mnemo.Sync;

/// <summary>
/// The local files that synced records refer to by name. A name is the file's content hash, so the
/// same name on two devices always means the same bytes.
/// </summary>
public interface ISyncAssetStore
{
    /// <summary>Every asset name that appears in <paramref name="text"/>, each once, in order of first appearance.</summary>
    IReadOnlyList<string> FindReferences(string text);

    /// <summary>The largest file the store accepts, in bytes. A remote blob too large to hold one is not downloaded.</summary>
    long MaxAssetBytes { get; }

    bool Exists(string name);

    /// <summary>The file's bytes, or null when it is not here or no longer holds the bytes its name stands for.</summary>
    Task<byte[]?> ReadAsync(string name, CancellationToken cancellationToken);

    /// <summary>
    /// Stores downloaded bytes under <paramref name="name"/>. Returns false and writes nothing when
    /// the bytes are not the ones the name stands for.
    /// </summary>
    Task<bool> WriteVerifiedAsync(string name, byte[] bytes, CancellationToken cancellationToken);
}

/// <summary>Assets a synced record names that have not been downloaded yet.</summary>
public interface ISyncPendingAssets
{
    bool IsPending(string name);
}
