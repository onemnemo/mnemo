using Mnemo.Sync;
using Mnemo.Sync.Crypto;
using Mnemo.Sync.State;

namespace Mnemo.Sync.Setup;

/// <summary>What the cloud held when it was last looked at.</summary>
public enum SyncCloud
{
    /// <summary>The look failed.</summary>
    Unknown,
    Empty,
    HasLibrary,
}

/// <param name="NewLibraryKdf">The stretch a new library uses. Argon2id with the default cost when null.</param>
/// <param name="MinimumIterations">The weakest PBKDF2 stretch an opened library may use.</param>
public sealed record SyncLinkOptions(PassphraseKdf? NewLibraryKdf = null, int MinimumIterations = LibrarySession.MinimumIterations);

/// <summary>
/// Links this device to a cloud library. It creates or opens the library with the passphrase and keeps the unlocked
/// key ring in the secret store to open it from later. The state file is only deleted when the device links to
/// another library than the one it was pinned to.
/// </summary>
public sealed class SyncLibraryLink
{
    /// <summary>
    /// The shortest passphrase a new library accepts. There are no other rules because length is what makes a
    /// passphrase strong.
    /// </summary>
    public const int MinimumPassphraseLength = 10;

    private const int ClearRounds = 6;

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

    /// <summary>The library the state is pinned to. Null when there is no state yet.</summary>
    public async Task<SyncStateLink?> ReadLinkAsync(CancellationToken cancellationToken)
    {
        if (!File.Exists(StatePath))
            return null;
        return await new SqliteSyncStateStore(StatePath).ReadLinkAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task<SyncCloud> ProbeAsync(ISyncTransport transport, CancellationToken cancellationToken)
    {
        if (await LibrarySession.ListNewestHeaderAsync(transport, cancellationToken).ConfigureAwait(false) is not null)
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
    /// Opens the library with the passphrase and keeps nothing. The pinned version is only checked when the library
    /// is the same one because a replaced library starts its versions again.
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

    /// <summary>
    /// Keeps the key ring of the session. The state is dropped first when it belongs to another library.
    /// </summary>
    public async Task AdoptAsync(LibrarySession session, CancellationToken cancellationToken)
    {
        _resumed = null;
        if (await PinsOtherLibraryAsync(session, cancellationToken).ConfigureAwait(false))
            SyncFiles.DeleteState(_syncDirectory);
        await _secrets.SetAsync(SyncFiles.RingSecretKey, session.ExportRing(), cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// Opens the library from the kept key ring. Throws <see cref="PassphraseNeededException"/> when there is none.
    /// </summary>
    /// <remarks>
    /// The last session is used again while the transport, the key ring and the newest listed header are the same.
    /// The header is compared with its tag because a library that was deleted and created again has the same header
    /// name but another tag. A transport without tags reads the header every time.
    /// </remarks>
    public async Task<LibrarySession> ResumeAsync(ISyncTransport transport, CancellationToken cancellationToken)
    {
        var ring = await _secrets.GetAsync(SyncFiles.RingSecretKey, cancellationToken).ConfigureAwait(false)
            ?? throw new PassphraseNeededException("No key ring is kept on this device.");
        if (_resumed is { } last && ReferenceEquals(last.Transport, transport) && last.Ring == ring && last.Session.Header is { Tag: not null } header)
        {
            if (await LibrarySession.ListNewestHeaderAsync(transport, cancellationToken).ConfigureAwait(false) == header)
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

    /// <summary>Drops the state so the next run joins as a new device.</summary>
    public void ResetState()
    {
        _resumed = null;
        SyncFiles.DeleteState(_syncDirectory);
    }

    /// <summary>
    /// Deletes every object in the cloud folder, the header last. If this stops half way the cloud still counts as a
    /// library. Nothing new is then created on top of the rest and the next try deletes it. A listing can lag behind
    /// a write. This repeats until a listing and a read of the first header both find nothing.
    /// </summary>
    public async Task ClearCloudAsync(ISyncTransport transport, CancellationToken cancellationToken)
    {
        _resumed = null;
        for (var round = 0; round < ClearRounds; round++)
        {
            var names = (await transport.ListAsync("", null, cancellationToken).ConfigureAwait(false)).Select(i => i.Name).ToList();
            var records = names.Where(n => !n.StartsWith(LibrarySession.HeaderPrefix, StringComparison.Ordinal)).ToList();
            if (records.Count > 0)
            {
                await transport.DeleteManyAsync(records, cancellationToken).ConfigureAwait(false);
                continue;
            }
            foreach (var name in names)
                await transport.DeleteAsync(name, cancellationToken).ConfigureAwait(false);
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
