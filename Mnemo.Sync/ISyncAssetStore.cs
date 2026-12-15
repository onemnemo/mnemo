namespace Mnemo.Sync;

/// <summary>
/// The local files that synced records refer to by name. A name is the content hash of the file. The same name
/// means the same bytes on every device.
/// </summary>
public interface ISyncAssetStore
{
    /// <summary>Every asset name in <paramref name="text"/>, each once and in order of first appearance.</summary>
    IReadOnlyList<string> FindReferences(string text);

    /// <summary>The largest file the store accepts in bytes. A larger remote blob is not downloaded.</summary>
    long MaxAssetBytes { get; }

    bool Exists(string name);

    /// <summary>Returns null when the file is not here or its bytes no longer match its name.</summary>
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
