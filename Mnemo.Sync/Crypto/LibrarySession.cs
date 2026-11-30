using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Mnemo.Sync;

namespace Mnemo.Sync.Crypto;

/// <summary>
/// How the passphrase is stretched, stored in the header so any device can unlock it. For Argon2id
/// <see cref="Iterations"/> is the number of passes. Headers written before Argon2id have no memory
/// or lane count and use PBKDF2.
/// </summary>
public sealed record PassphraseKdf(string Name, int Iterations, string Salt, int MemoryKiB = 0, int Parallelism = 0);

/// <summary>The one plaintext object of a library. It holds the key ring wrapped under the passphrase.</summary>
public sealed record LibraryHeader(int Format, int Version, string LibraryId, PassphraseKdf Kdf, string WrappedRing);

public sealed class LibraryMissingException : Exception
{
    public LibraryMissingException(string message)
        : base(message)
    {
    }
}

public sealed class WrongPassphraseException : Exception
{
    public WrongPassphraseException(Exception inner)
        : base("The passphrase does not unlock this library.", inner)
    {
    }
}

/// <summary>
/// An unlocked library: its id and the sealer built from its key ring. Headers are created once and
/// never overwritten. A device pins the highest header version it has seen, refuses a lower one,
/// and refuses to create a library when one it knew has disappeared.
/// </summary>
public sealed class LibrarySession
{
    /// <summary>The KDF cost floor. A store cannot make a device unlock with a weaker one.</summary>
    public const int MinimumIterations = 200_000;

    public const int DefaultIterations = 600_000;

    /// <summary>Upper bound on the stretch, so a tampered header cannot hang a device.</summary>
    public const int MaximumIterations = 10_000_000;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private readonly LibraryKeyRing _ring;

    private LibrarySession(string libraryId, int headerVersion, LibraryKeyRing ring)
    {
        LibraryId = libraryId;
        HeaderVersion = headerVersion;
        _ring = ring;
        Sealer = new RecordSealer(ring);
    }

    public string LibraryId { get; }

    public int HeaderVersion { get; }

    public RecordSealer Sealer { get; }

    /// <summary>The header object a resume read, by name and size, so a later remote check can tell it changed. Null otherwise.</summary>
    public SyncObjectInfo? Header { get; private init; }

    public static string HeaderName(int version) => $"library/{version:D8}.json";

    /// <summary>
    /// Opens the library the store holds: the newest listed header, or the pinned or first header by
    /// name when the listing is empty. Never creates one. Throws <see cref="LibraryMissingException"/>
    /// when a library this device knew is gone and <see cref="NoLibraryException"/> when there never was one.
    /// </summary>
    public static async Task<LibrarySession> OpenExistingAsync(
        ISyncTransport transport,
        string passphrase,
        int pinnedVersion,
        CancellationToken cancellationToken,
        int minimumIterations = MinimumIterations)
    {
        var (name, bytes, _) = await FindHeaderAsync(transport, pinnedVersion, cancellationToken).ConfigureAwait(false);
        if (bytes is null)
        {
            if (pinnedVersion > 0)
                throw new LibraryMissingException("The cloud copy of this library was removed. Nothing was recreated.");
            throw new NoLibraryException();
        }
        var header = ReadHeader(name, bytes, pinnedVersion);
        ValidateKdf(header.Kdf, minimumIterations);
        return Unlock(header, passphrase);
    }

    /// <summary>
    /// Creates a library in an empty store. Throws <see cref="LibraryExistsException"/> when the store
    /// already holds one, including one another device wrote between the check and the write. Never opens.
    /// </summary>
    public static async Task<LibrarySession> CreateNewAsync(
        ISyncTransport transport,
        string passphrase,
        PassphraseKdf? kdf,
        CancellationToken cancellationToken)
    {
        var (_, existing, _) = await FindHeaderAsync(transport, 0, cancellationToken).ConfigureAwait(false);
        if (existing is not null)
            throw new LibraryExistsException();
        return await CreateAsync(transport, passphrase, kdf ?? DefaultKdf(), cancellationToken).ConfigureAwait(false)
            ?? throw new LibraryExistsException();
    }

    /// <summary>
    /// Opens the library from a key ring saved by <see cref="ExportRing"/>, without the passphrase.
    /// The newest header must belong to the ring's library and be no newer than the ring, otherwise
    /// <see cref="LibraryChangedException"/> or <see cref="PassphraseNeededException"/> says why not.
    /// </summary>
    public static async Task<LibrarySession> ResumeAsync(
        ISyncTransport transport,
        string savedRing,
        int pinnedVersion,
        CancellationToken cancellationToken)
    {
        var saved = ReadRing(savedRing);
        var (name, bytes, listed) = await FindHeaderAsync(transport, Math.Max(pinnedVersion, saved.Version), cancellationToken).ConfigureAwait(false);
        if (bytes is null)
            throw new LibraryMissingException("The cloud copy of this library was removed. Nothing was recreated.");
        var header = ReadHeader(name, bytes, pinnedVersion);
        if (header.LibraryId != saved.LibraryId)
            throw new LibraryChangedException();
        if (header.Version > saved.Version)
            throw new PassphraseNeededException("The library has a newer key version than this device holds.");
        if (header.Version < saved.Version)
            throw new SyncIntegrityException("The cloud library went back to an older key version.");
        return new LibrarySession(saved.LibraryId, saved.Version, RingFrom(saved.Ring)) { Header = listed is not null && listed.Size == bytes.Length ? listed : new SyncObjectInfo(name, bytes.Length) };
    }

    /// <summary>The unlocked key ring as text, to keep in a secret store. It never holds the passphrase.</summary>
    public string ExportRing() =>
        JsonSerializer.Serialize(new SavedRing(LibraryId, HeaderVersion, RingToJson(_ring)), Json);

    private static SavedRing ReadRing(string text)
    {
        try
        {
            var saved = JsonSerializer.Deserialize<SavedRing>(text, Json);
            if (saved?.Ring?.Keys is null || string.IsNullOrEmpty(saved.LibraryId) || saved.Version < 1)
                throw new PassphraseNeededException("The saved key ring is empty.");
            _ = RingFrom(saved.Ring);
            return saved;
        }
        catch (Exception ex) when (ex is JsonException or FormatException or ArgumentException)
        {
            throw new PassphraseNeededException("The saved key ring cannot be read.");
        }
    }

    /// <summary>
    /// The newest header and its bytes, or the expected one by name when a listing trails a write. Null bytes
    /// when none exists. <c>Listed</c> is the listing's entry for it, null when the header was found by name.
    /// </summary>
    private static async Task<(string Name, byte[]? Bytes, SyncObjectInfo? Listed)> FindHeaderAsync(ISyncTransport transport, int pinnedVersion, CancellationToken cancellationToken)
    {
        var headers = await transport.ListAsync("library/", null, cancellationToken).ConfigureAwait(false);
        if (headers.Count > 0)
        {
            var newest = headers.OrderBy(h => h.Name, StringComparer.Ordinal).Last();
            return (newest.Name, await transport.GetAsync(newest.Name, cancellationToken).ConfigureAwait(false), newest);
        }
        var expected = HeaderName(Math.Max(1, pinnedVersion));
        return (expected, await TryGetAsync(transport, expected, cancellationToken).ConfigureAwait(false), null);
    }

    private static LibraryHeader ReadHeader(string name, byte[] bytes, int pinnedVersion)
    {
        LibraryHeader? header;
        try
        {
            header = JsonSerializer.Deserialize<LibraryHeader>(bytes, Json);
        }
        catch (JsonException ex)
        {
            throw new SyncIntegrityException("The library header is not valid.", ex);
        }
        if (header is null)
            throw new SyncIntegrityException("The library header is empty.");
        if (name != HeaderName(header.Version))
            throw new SyncIntegrityException("The library header does not match its name.");
        if (header.Version < pinnedVersion)
            throw new SyncIntegrityException("The cloud library went back to an older key version.");
        return header;
    }

    private static async Task<byte[]?> TryGetAsync(ISyncTransport transport, string name, CancellationToken cancellationToken)
    {
        try
        {
            return await transport.GetAsync(name, cancellationToken).ConfigureAwait(false);
        }
        catch (SyncTransportException ex) when (ex.Failure == SyncTransportFailure.NotFound)
        {
            return null;
        }
    }

    /// <summary>The stretch a new library uses. The salt is filled in when the library is created.</summary>
    public static PassphraseKdf DefaultKdf() =>
        new(Argon2Kdf.Name, Argon2Kdf.DefaultPasses, "", Argon2Kdf.DefaultMemoryKiB, Argon2Kdf.DefaultParallelism);

    private static void ValidateKdf(PassphraseKdf kdf, int minimumIterations)
    {
        switch (kdf.Name)
        {
            case Argon2Kdf.Name:
                if (kdf.Iterations > Argon2Kdf.MaximumPasses
                    || kdf.MemoryKiB > Argon2Kdf.MaximumMemoryKiB
                    || kdf.Parallelism > Argon2Kdf.MaximumParallelism)
                    throw new SyncIntegrityException("The library asks for more passphrase stretching than this app will run.");
                if (kdf.Iterations < Argon2Kdf.MinimumPasses
                    || kdf.MemoryKiB < Argon2Kdf.MinimumMemoryKiB
                    || kdf.Parallelism < 1)
                    throw new SyncIntegrityException("The library asks for a weaker passphrase stretch than this app allows.");
                break;
            case "pbkdf2-sha256":
                if (kdf.Iterations > MaximumIterations)
                    throw new SyncIntegrityException("The library asks for more passphrase stretching than this app will run.");
                if (kdf.Iterations < minimumIterations)
                    throw new SyncIntegrityException("The library asks for a weaker passphrase stretch than this app allows.");
                break;
            default:
                throw new SyncIntegrityException($"The library uses the key derivation \"{kdf.Name}\", which this version does not know.");
        }
    }

    /// <summary>Creates the first header, or returns null when another device already wrote one.</summary>
    private static async Task<LibrarySession?> CreateAsync(
        ISyncTransport transport,
        string passphrase,
        PassphraseKdf template,
        CancellationToken cancellationToken)
    {
        var libraryId = Guid.NewGuid().ToString("N");
        var kdf = template with { Salt = Convert.ToBase64String(RandomNumberGenerator.GetBytes(16)) };
        var ring = LibraryKeyRing.CreateNew();
        var header = new LibraryHeader(1, 1, libraryId, kdf, Wrap(ring, passphrase, kdf, libraryId, 1));
        var created = await transport
            .PutNewAsync(HeaderName(1), JsonSerializer.SerializeToUtf8Bytes(header, Json), cancellationToken)
            .ConfigureAwait(false);
        return created ? new LibrarySession(libraryId, 1, ring) : null;
    }

    private static LibrarySession Unlock(LibraryHeader header, string passphrase)
    {
        if (header.Format != 1)
            throw new SyncIntegrityException($"The library header format {header.Format} is not supported by this version.");
        byte[] wrapped;
        try
        {
            wrapped = Convert.FromBase64String(header.WrappedRing);
        }
        catch (FormatException ex)
        {
            throw new SyncIntegrityException("The wrapped key ring is not valid.", ex);
        }
        if (wrapped.Length <= 28)
            throw new SyncIntegrityException("The wrapped key ring is too short.");
        var key = Derive(passphrase, header.Kdf);
        byte[] plain;
        try
        {
            using var aes = new AesGcm(key, 16);
            plain = new byte[wrapped.Length - 28];
            aes.Decrypt(wrapped.AsSpan(0, 12), wrapped.AsSpan(28), wrapped.AsSpan(12, 16), plain, RingAad(header.LibraryId, header.Version));
        }
        catch (CryptographicException ex)
        {
            throw new WrongPassphraseException(ex);
        }

        var stored = JsonSerializer.Deserialize<RingJson>(plain, Json)
            ?? throw new SyncIntegrityException("The key ring is empty.");
        return new LibrarySession(header.LibraryId, header.Version, RingFrom(stored));
    }

    private static LibraryKeyRing RingFrom(RingJson stored) =>
        new(stored.Keys.ToDictionary(k => int.Parse(k.Key, System.Globalization.CultureInfo.InvariantCulture), k => Convert.FromBase64String(k.Value)), stored.Current);

    private static RingJson RingToJson(LibraryKeyRing ring) =>
        new(ring.CurrentKeyId, ring.Keys.ToDictionary(k => k.Key.ToString(System.Globalization.CultureInfo.InvariantCulture), k => Convert.ToBase64String(k.Value)));

    private static string Wrap(LibraryKeyRing ring, string passphrase, PassphraseKdf kdf, string libraryId, int version)
    {
        var plain = JsonSerializer.SerializeToUtf8Bytes(RingToJson(ring), Json);
        var output = new byte[28 + plain.Length];
        RandomNumberGenerator.Fill(output.AsSpan(0, 12));
        using var aes = new AesGcm(Derive(passphrase, kdf), 16);
        aes.Encrypt(output.AsSpan(0, 12), plain, output.AsSpan(28), output.AsSpan(12, 16), RingAad(libraryId, version));
        return Convert.ToBase64String(output);
    }

    private static byte[] Derive(string passphrase, PassphraseKdf kdf)
    {
        var password = Encoding.UTF8.GetBytes(passphrase);
        var salt = Convert.FromBase64String(kdf.Salt);
        return kdf.Name switch
        {
            Argon2Kdf.Name => Argon2Kdf.Derive(password, salt, kdf.Iterations, kdf.MemoryKiB, kdf.Parallelism, 32),
            "pbkdf2-sha256" => Rfc2898DeriveBytes.Pbkdf2(password, salt, kdf.Iterations, HashAlgorithmName.SHA256, 32),
            _ => throw new SyncIntegrityException($"The library uses the key derivation \"{kdf.Name}\", which this version does not know."),
        };
    }

    private static byte[] RingAad(string libraryId, int version) =>
        Encoding.UTF8.GetBytes($"mnemo/ring/v1|{libraryId}|{version}");

    private sealed record RingJson(int Current, Dictionary<string, string> Keys);

    private sealed record SavedRing(string LibraryId, int Version, RingJson Ring)
    {
        // The generated text would print the keys.
        public override string ToString() => nameof(SavedRing);
    }
}
