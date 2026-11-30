using Mnemo.Sync;
using Mnemo.Sync.Crypto;
using Mnemo.Sync.State;

namespace Mnemo.Sync.Setup;

/// <summary>What the cloud holds, as far as the last look could tell.</summary>
public enum SyncCloud
{
    /// <summary>The look failed, so nothing is known.</summary>
    Unknown,
    Empty,
    HasLibrary,
}

/// <param name="NewLibraryKdf">The stretch a created library uses; the default Argon2id when null.</param>
/// <param name="MinimumIterations">The weakest PBKDF2 stretch an opened library may use.</param>
public sealed record SyncLinkOptions(PassphraseKdf? NewLibraryKdf = null, int MinimumIterations = LibrarySession.MinimumIterations);

/// <summary>
/// Links this device to a cloud library: looks for one, creates or opens it with the passphrase,
/// keeps the unlocked key ring in the secret store and opens the library from it later. The state
/// file goes only when the device links to a different library than the one it was pinned to.
/// </summary>
public sealed class SyncLibraryLink
{
    /// <summary>The shortest passphrase a new library accepts. Length is what makes one strong, so there are no other rules.</summary>
    public const int MinimumPassphraseLength = 10;

    private const int ClearRounds = 5;

    private readonly string _syncDirectory;
    private readonly ISecretStore _secrets;
    private readonly SyncLinkOptions _options;

    public SyncLibraryLink(string syncDirectory, ISecretStore secrets, SyncLinkOptions? options = null)
    {
        _syncDirectory = syncDirectory;
        _secrets = secrets;
        _options = options ?? new SyncLinkOptions();
    }

    public string StatePath => SyncFiles.StatePath(_syncDirectory);

    /// <summary>The library the state is pinned to, or null when there is no state yet.</summary>
    public async Task<SyncStateLink?> ReadLinkAsync(CancellationToken cancellationToken)
    {
        if (!File.Exists(StatePath))
            return null;
        return await new SqliteSyncStateStore(StatePath).ReadLinkAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task<SyncCloud> ProbeAsync(ISyncTransport transport, CancellationToken cancellationToken)
    {
        if ((await transport.ListAsync("library/", null, cancellationToken).ConfigureAwait(false)).Count > 0)
            return SyncCloud.HasLibrary;
        try
        {
            await transport.GetAsync(LibrarySession.HeaderName(1), cancellationToken).ConfigureAwait(false);
            return SyncCloud.HasLibrary;
        }
        catch (SyncTransportException ex) when (ex.Failure == SyncTransportFailure.NotFound)
        {
            return SyncCloud.Empty;
        }
    }

    /// <summary>Creates a library in an empty cloud. Throws <see cref="LibraryExistsException"/> when there is one.</summary>
    public Task<LibrarySession> CreateAsync(ISyncTransport transport, string passphrase, CancellationToken cancellationToken) =>
        LibrarySession.CreateNewAsync(transport, passphrase, _options.NewLibraryKdf, cancellationToken);

    /// <summary>
    /// Opens the cloud's library with the passphrase without keeping anything. The pin is checked only
    /// against the library it belongs to, because a replaced library starts its versions again.
    /// </summary>
    public async Task<LibrarySession> OpenAsync(ISyncTransport transport, string passphrase, CancellationToken cancellationToken)
    {
        var session = await LibrarySession.OpenExistingAsync(transport, passphrase, 0, cancellationToken, _options.MinimumIterations).ConfigureAwait(false);
        var link = await ReadLinkAsync(cancellationToken).ConfigureAwait(false);
        if (link is not null && link.LibraryId == session.LibraryId && session.HeaderVersion < link.PinnedVersion)
            throw new SyncIntegrityException("The cloud library went back to an older key version.");
        return session;
    }

    /// <summary>True when the state is pinned to a library other than <paramref name="session"/>'s.</summary>
    public async Task<bool> PinsOtherLibraryAsync(LibrarySession session, CancellationToken cancellationToken)
    {
        var link = await ReadLinkAsync(cancellationToken).ConfigureAwait(false);
        return link is { LibraryId.Length: > 0 } && link.LibraryId != session.LibraryId;
    }

    /// <summary>Keeps the session's key ring, dropping the state first when it belongs to another library.</summary>
    public async Task AdoptAsync(LibrarySession session, CancellationToken cancellationToken)
    {
        _resumed = null;
        if (await PinsOtherLibraryAsync(session, cancellationToken).ConfigureAwait(false))
            SyncFiles.DeleteState(_syncDirectory);
        await _secrets.SetAsync(SyncFiles.RingSecretKey, session.ExportRing(), cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Opens the library from the kept key ring. Throws <see cref="PassphraseNeededException"/> when there is none.</summary>
    /// <remarks>
    /// The session of the last resume is used again while the transport and the key ring are the same
    /// and the newest listed header is the very object it read, tag included. A library deleted and
    /// created again, or another account's library, has the same header name but another tag, so it
    /// is read and checked in full. A transport without tags reads the header every time.
    /// </remarks>
    public async Task<LibrarySession> ResumeAsync(ISyncTransport transport, CancellationToken cancellationToken)
    {
        var ring = await _secrets.GetAsync(SyncFiles.RingSecretKey, cancellationToken).ConfigureAwait(false)
            ?? throw new PassphraseNeededException("No key ring is kept on this device.");
        if (_resumed is { } last && ReferenceEquals(last.Transport, transport) && last.Ring == ring && last.Session.Header is { Tag: not null } header)
        {
            var headers = await transport.ListAsync("library/", null, cancellationToken).ConfigureAwait(false);
            if (headers.Count > 0 && headers.OrderBy(h => h.Name, StringComparer.Ordinal).Last() == header)
                return last.Session;
        }
        _resumed = null;
        var link = await ReadLinkAsync(cancellationToken).ConfigureAwait(false);
        var session = await LibrarySession.ResumeAsync(transport, ring, 0, cancellationToken).ConfigureAwait(false);
        if (link is not null && link.LibraryId == session.LibraryId && session.HeaderVersion < link.PinnedVersion)
            throw new SyncIntegrityException("The cloud library went back to an older key version.");
        _resumed = new Resumed(transport, ring, session);
        return session;
    }

    private Resumed? _resumed;

    private sealed record Resumed(ISyncTransport Transport, string Ring, LibrarySession Session);

    public Task ForgetRingAsync(CancellationToken cancellationToken) =>
        _secrets.DeleteAsync(SyncFiles.RingSecretKey, cancellationToken);

    /// <summary>Drops the state, so the next run joins as a new device.</summary>
    public void ResetState()
    {
        _resumed = null;
        SyncFiles.DeleteState(_syncDirectory);
    }

    /// <summary>
    /// Deletes every object in the cloud folder. Repeats until a listing and a read of the first
    /// header both find nothing, so a create afterwards cannot land beside a header a lagging listing hid.
    /// </summary>
    public async Task ClearCloudAsync(ISyncTransport transport, CancellationToken cancellationToken)
    {
        _resumed = null;
        for (var round = 0; round < ClearRounds; round++)
        {
            var names = await transport.ListAsync("", null, cancellationToken).ConfigureAwait(false);
            foreach (var info in names)
                await transport.DeleteAsync(info.Name, cancellationToken).ConfigureAwait(false);
            if (names.Count == 0 && await ProbeAsync(transport, cancellationToken).ConfigureAwait(false) == SyncCloud.Empty)
                return;
            if (names.Count == 0)
                await transport.DeleteAsync(LibrarySession.HeaderName(1), cancellationToken).ConfigureAwait(false);
        }
        throw new SyncTransportException(SyncTransportFailure.Transient, "The cloud folder still held objects after it was cleared.");
    }

    /// <summary>This device's item count per kind from one full read of every adapter.</summary>
    public static async Task<IReadOnlyDictionary<string, int>> CountLocalAsync(IEnumerable<ISyncEntityAdapter> adapters, CancellationToken cancellationToken)
    {
        var counts = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var adapter in adapters)
            counts[adapter.Kind] = (await adapter.ScanAsync(cancellationToken).ConfigureAwait(false)).Count;
        return counts;
    }
}
