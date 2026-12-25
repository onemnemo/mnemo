using Mnemo.Sync;
using Mnemo.Sync.Assets;
using Mnemo.Sync.Engine;
using Mnemo.Sync.Setup;
using Mnemo.Sync.Transports.GoogleDrive;

namespace Mnemo.Host.Sync;

public sealed class SyncCoordinatorOptions
{
    /// <summary>The sync folder of the profile with the state, config, lock, secrets and cache.</summary>
    public required string SyncDirectory { get; init; }

    /// <summary>Null on a platform with no secret store. Sync is unsupported there.</summary>
    public ISecretStore? Secrets { get; init; }

    /// <summary>Null when the build has no cloud client configured.</summary>
    public ISyncCloudAccount? Account { get; init; }

    /// <summary>Builds the adapters for one run. There is one for every kind that syncs.</summary>
    public required Func<IReadOnlyList<ISyncEntityAdapter>> Adapters { get; init; }

    /// <summary>
    /// Whether this profile has a database. Sync cannot be turned on and does not run while it has one.
    /// </summary>
    public required Func<CancellationToken, Task<bool>> DatabasesExist { get; init; }

    public required SyncHints Hints { get; init; }

    public ISyncAssetStore? Assets { get; init; }

    public SyncPendingAssets? PendingAssets { get; init; }

    /// <summary>True when another app process runs on this profile.</summary>
    public Func<bool> AnotherInstanceRunning { get; init; } = () => false;

    /// <summary>True while a profile restore still has to turn sync off.</summary>
    public Func<bool> RestoreUnfinished { get; init; } = () => false;

    public Func<Uri, Task> OpenBrowser { get; init; } = _ => Task.CompletedTask;

    /// <summary>
    /// The text the browser tab shows at the end. It is read when a sign-in starts so it follows the app language.
    /// </summary>
    public Func<GoogleSignInPages> SignInPages { get; init; } = () => GoogleSignInPages.English;

    public SyncLinkOptions? Link { get; init; }

    public SyncOptions? Engine { get; init; }

    public SyncBackoff? Backoff { get; init; }
}
