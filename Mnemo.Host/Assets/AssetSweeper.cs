using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services;

namespace Mnemo.Host.Assets;

public sealed record AssetSweepResult(bool Swept, string? SkipReason, int Scanned, int Deleted)
{
    public static AssetSweepResult Skipped(string reason) => new(false, reason, 0, 0);
}

public sealed class AssetSweeper
{
    private readonly ManagedAssetStore _store;
    private readonly IReadOnlyList<IAssetReferenceSource> _sources;
    private readonly AssetSessionRegistry _sessions;
    private readonly ImageFileLocks _locks;
    private readonly ILoggerService _logger;
    private readonly TimeSpan _grace;
    private readonly Func<string?> _standDown;
    private readonly SemaphoreSlim _running = new(1, 1);

    public AssetSweeper(
        ManagedAssetStore store,
        IReadOnlyList<IAssetReferenceSource> sources,
        AssetSessionRegistry sessions,
        ImageFileLocks locks,
        ILoggerService logger,
        TimeSpan? grace = null,
        Func<string?>? standDown = null)
    {
        _store = store;
        _sources = sources;
        _sessions = sessions;
        _locks = locks;
        _logger = logger;
        _grace = grace ?? ImageFileLocks.DefaultGrace;
        _standDown = standDown ?? (() => null);
    }

    /// <summary>Runs a sweep without waiting and logs any failure instead of throwing.</summary>
    public void SweepInBackground()
    {
        _ = Task.Run(async () =>
        {
            try
            {
                await SweepAsync().ConfigureAwait(false);
            }
            catch (Exception ex)
            {
                _logger.Error("Mnemo.Host", $"Asset sweep of '{_store.Directory}' failed.", ex);
            }
        });
    }

    public async Task<AssetSweepResult> SweepAsync(CancellationToken cancellationToken = default)
    {
        foreach (var source in _sources)
        {
            if (!source.IsReady)
                return AssetSweepResult.Skipped("a reference source is not ready");
        }
        if (_sessions.ActiveCount > 0)
            return AssetSweepResult.Skipped("an editing session is open");
        if (_standDown() is { } held)
            return AssetSweepResult.Skipped(held);
        // A second concurrent sweep would delete the same files twice.
        if (!await _running.WaitAsync(0, cancellationToken).ConfigureAwait(false))
            return AssetSweepResult.Skipped("a sweep is already running");

        try
        {
            return await SweepLockedAsync(cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            _running.Release();
        }
    }

    private async Task<AssetSweepResult> SweepLockedAsync(CancellationToken cancellationToken)
    {
        var directory = _store.Directory;
        var files = Directory.Exists(directory) ? Directory.GetFiles(directory) : [];
        if (files.Length == 0)
            return new AssetSweepResult(true, null, 0, 0);

        var referenced = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var source in _sources)
        {
            foreach (var id in await source.CollectReferencedIdsAsync(cancellationToken).ConfigureAwait(false))
                referenced.Add(id);
        }

        var deleted = 0;

        foreach (var path in files)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var name = Path.GetFileName(path);

            var pendingUpload = name.EndsWith(SharedImageStore.PendingSuffix, StringComparison.OrdinalIgnoreCase);
            // Only asset-shaped names are deleted so OS metadata survives.
            if (!pendingUpload && !_store.IsValidAssetId(name))
                continue;
            if (!pendingUpload
                && (referenced.Contains(name) || referenced.Contains(Path.GetFileNameWithoutExtension(name))))
                continue;
            // A session opened mid-sweep can reference files the earlier corpus read missed.
            if (_sessions.ActiveCount > 0)
                return new AssetSweepResult(true, "aborted: an editing session opened mid-sweep", files.Length, deleted);
            if (_standDown() is { } heldMidSweep)
                return new AssetSweepResult(true, $"aborted: {heldMidSweep}", files.Length, deleted);

            if (await TryDeleteAsync(path, cancellationToken).ConfigureAwait(false))
                deleted++;
        }

        if (deleted > 0)
            _logger.Info("Mnemo.Host", $"Asset sweep removed {deleted} orphaned file(s) from '{directory}'.");
        return new AssetSweepResult(true, null, files.Length, deleted);
    }

    private async Task<bool> TryDeleteAsync(string path, CancellationToken cancellationToken)
    {
        try
        {
            return await _locks.DeleteIfStaleAsync(path, _grace, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            _logger.Warning("Mnemo.Host", $"Asset sweep could not delete '{path}': {ex.Message}");
            return false;
        }
    }
}
