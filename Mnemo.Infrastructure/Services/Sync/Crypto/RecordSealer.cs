using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;

namespace Mnemo.Infrastructure.Services.Sync.Crypto;

/// <summary>The library keys, by key id. New writes use <see cref="CurrentKeyId"/>, older ids stay to read history.</summary>
public sealed class LibraryKeyRing
{
    public const int KeyLength = 32;

    private readonly Dictionary<int, byte[]> _keys;

    public LibraryKeyRing(Dictionary<int, byte[]> keys, int currentKeyId)
    {
        if (!keys.ContainsKey(currentKeyId))
            throw new ArgumentException("The current key id is not in the ring.", nameof(currentKeyId));
        _keys = keys;
        CurrentKeyId = currentKeyId;
    }

    public int CurrentKeyId { get; }

    public IReadOnlyDictionary<int, byte[]> Keys => _keys;

    public static LibraryKeyRing CreateNew() =>
        new(new Dictionary<int, byte[]> { [1] = RandomNumberGenerator.GetBytes(KeyLength) }, 1);
}

/// <summary>
/// Encrypts synced objects with AES-256-GCM. Every object gets its own sub-key from HKDF over the
/// ring key and a random salt, so a random nonce is safe at any volume. The associated data ties
/// an object to the slot it was written for, so a store cannot move or relabel it.
/// </summary>
public sealed class RecordSealer
{
    private const int SaltLength = 16;
    private const int NonceLength = 12;
    private const int TagLength = 16;
    private const int HeaderLength = 3 + 4 + SaltLength + NonceLength + TagLength;
    private static readonly byte[] Magic = "MS1"u8.ToArray();
    private static readonly byte[] Info = "mnemo/record/v1"u8.ToArray();
    private static readonly byte[] BlobIdInfo = "mnemo/blob-id/v1"u8.ToArray();

    private readonly LibraryKeyRing _ring;
    private byte[]? _blobIdKey;

    public RecordSealer(LibraryKeyRing ring)
    {
        _ring = ring;
    }

    public byte[] Seal(ReadOnlySpan<byte> plain, string associatedData)
    {
        var keyId = _ring.CurrentKeyId;
        var output = new byte[HeaderLength + plain.Length];
        Magic.CopyTo(output, 0);
        BinaryPrimitives.WriteInt32BigEndian(output.AsSpan(3), keyId);
        var salt = output.AsSpan(7, SaltLength);
        var nonce = output.AsSpan(7 + SaltLength, NonceLength);
        var tag = output.AsSpan(7 + SaltLength + NonceLength, TagLength);
        RandomNumberGenerator.Fill(salt);
        RandomNumberGenerator.Fill(nonce);

        var subKey = SubKey(_ring.Keys[keyId], salt);
        using var aes = new AesGcm(subKey, TagLength);
        aes.Encrypt(nonce, plain, output.AsSpan(HeaderLength, plain.Length), tag, Aad(keyId, associatedData));
        return output;
    }

    public byte[] Open(ReadOnlySpan<byte> sealedBytes, string associatedData)
    {
        if (sealedBytes.Length < HeaderLength || !sealedBytes[..3].SequenceEqual(Magic))
            throw new SyncIntegrityException("The object is not a sealed Mnemo record.");
        var keyId = BinaryPrimitives.ReadInt32BigEndian(sealedBytes[3..]);
        if (!_ring.Keys.TryGetValue(keyId, out var key))
            throw new SyncKeyUnavailableException($"The object uses key {keyId}, which this device does not have.");

        var salt = sealedBytes.Slice(7, SaltLength);
        var nonce = sealedBytes.Slice(7 + SaltLength, NonceLength);
        var tag = sealedBytes.Slice(7 + SaltLength + NonceLength, TagLength);
        var cipher = sealedBytes[HeaderLength..];
        var plain = new byte[cipher.Length];
        try
        {
            using var aes = new AesGcm(SubKey(key, salt), TagLength);
            aes.Decrypt(nonce, cipher, tag, plain, Aad(keyId, associatedData));
        }
        catch (CryptographicException ex)
        {
            throw new SyncIntegrityException("The object failed authentication.", ex);
        }
        return plain;
    }

    /// <summary>
    /// The remote id of an asset, a keyed hash of its local name, so the store never sees the
    /// content hash. It comes from key 1, which a rotation adds to rather than replaces.
    /// Throws <see cref="InvalidOperationException"/> when the ring lacks key 1.
    /// </summary>
    public string BlobId(string contentName)
    {
        if (_blobIdKey is null)
        {
            if (!_ring.Keys.TryGetValue(1, out var first))
                throw new InvalidOperationException("The key ring has no key 1, so asset ids cannot be derived.");
            var key = new byte[LibraryKeyRing.KeyLength];
            HKDF.DeriveKey(HashAlgorithmName.SHA256, first, key, ReadOnlySpan<byte>.Empty, BlobIdInfo);
            _blobIdKey = key;
        }
        return Convert.ToHexStringLower(HMACSHA256.HashData(_blobIdKey, Encoding.UTF8.GetBytes(contentName)));
    }

    private static byte[] SubKey(byte[] ringKey, ReadOnlySpan<byte> salt)
    {
        var key = new byte[LibraryKeyRing.KeyLength];
        HKDF.DeriveKey(HashAlgorithmName.SHA256, ringKey, key, salt, Info);
        return key;
    }

    private static byte[] Aad(int keyId, string associatedData) =>
        Encoding.UTF8.GetBytes($"{keyId}|{associatedData}");
}
