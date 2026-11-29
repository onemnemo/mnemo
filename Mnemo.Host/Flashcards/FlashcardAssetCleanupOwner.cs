using Mnemo.Host.Lifecycle;
using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;

namespace Mnemo.Host.Flashcards;

/// <remarks>Cards and material in the trash still name the file. A restored card would otherwise show a broken image.</remarks>
public sealed class FlashcardAssetCleanupOwner : IAssetCleanupOwner
{
    private readonly IFlashcardStore _store;
    private readonly ImageFileLocks _locks;
    private readonly HostInstanceLock _instanceLock;

    public FlashcardAssetCleanupOwner(IFlashcardStore store, ImageFileLocks locks, HostInstanceLock instanceLock)
    {
        _store = store;
        _locks = locks;
        _instanceLock = instanceLock;
    }

    public string Owner => FlashcardAssetReferences.AssetOwner;

    public bool IsReady => !_instanceLock.AnotherInstanceIsRunning();

    public async Task<AssetCleanupOutcome> DeleteIfUnreferencedAsync(string path, CancellationToken cancellationToken = default)
    {
        // Shared files are left to the startup sweep.
        if (string.IsNullOrWhiteSpace(path) || !MnemoAppPaths.IsPathUnderImagesDirectory(path))
            return AssetCleanupOutcome.Missing;

        // An unreadable collection throws. The job stays queued so a file a card still shows is not deleted.
        var referenced = await FlashcardAssetReferences
            .CollectReferencedPathsAsync(_store, cancellationToken)
            .ConfigureAwait(false);

        if (FlashcardAssetReferences.Contains(referenced, path))
            return AssetCleanupOutcome.StillReferenced;

        if (await _locks.DeleteIfStaleAsync(path, ImageFileLocks.DefaultGrace, cancellationToken).ConfigureAwait(false))
            return AssetCleanupOutcome.Deleted;
        return File.Exists(path) ? AssetCleanupOutcome.Deferred : AssetCleanupOutcome.Missing;
    }
}
