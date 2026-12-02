using Mnemo.Sync;
using Mnemo.Sync.Assets;
using Mnemo.Sync.Engine;
using Mnemo.Sync.Setup;
using Mnemo.Sync.Transports.GoogleDrive;

namespace Mnemo.Host.Sync;

/// <summary>Everything the coordinator is built from. The host composes it once; tests pass fakes.</summary>
public sealed class SyncCoordinatorOptions
{
    /// <summary>The profile's sync folder: state, config, lock, secrets and cache.</summary>
    public required string SyncDirectory { get; init; }

    /// <summary>Null on a platform with no secret store, where sync is unsupported.</summary>
    public ISecretStore? Secrets { get; init; }

    /// <summary>Null when the build has no cloud client configured.</summary>
    public ISyncCloudAccount? Account { get; init; }

    /// <summary>Builds the adapters for one run, every kind that syncs.</summary>
    public required Func<IReadOnlyList<ISyncEntityAdapter>> Adapters { get; init; }

    /// <summary>Whether this profile has a database. While it does, sync neither turns on nor runs.</summary>
    public required Func<CancellationToken, Task<bool>> DatabasesExist { get; init; }

    public required SyncHints Hints { get; init; }

    public ISyncAssetStore? Assets { get; init; }

    public SyncPendingAssets? PendingAssets { get; init; }

    /// <summary>True when another app process runs on this profile.</summary>
    public Func<bool> AnotherInstanceRunning { get; init; } = () => false;

    public Func<Uri, Task> OpenBrowser { get; init; } = _ => Task.CompletedTask;

    /// <summary>The browser tab's closing sentences, resolved when a sign-in starts so they follow the app language.</summary>
    public Func<GoogleSignInPages> SignInPages { get; init; } = () => GoogleSignInPages.English;

    public SyncLinkOptions? Link { get; init; }

    public SyncOptions? Engine { get; init; }

    public SyncBackoff? Backoff { get; init; }
}
