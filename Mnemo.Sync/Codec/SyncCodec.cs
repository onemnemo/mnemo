using System.Buffers.Binary;
using System.IO.Compression;
using System.Numerics;
using System.Text.Json;
using Mnemo.Sync;
using Mnemo.Sync.Crypto;

namespace Mnemo.Sync.Codec;

/// <summary>
/// Turns a changeset into the bytes that get encrypted: JSON, compressed, then padded so the
/// stored size only reveals a size bucket.
/// </summary>
public static class SyncCodec
{
    /// <summary>The largest changeset body accepted after decompression.</summary>
    public const int MaxUnpackedBytes = 256 * 1024 * 1024;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static byte[] Pack(SyncChangeset changeset) => PackJson(changeset);

    public static byte[] PackSnapshot(SyncSnapshot snapshot) => PackJson(snapshot);

    /// <summary>The snapshot, or null when it is in a format this version does not know.</summary>
    public static SyncSnapshot? UnpackSnapshot(ReadOnlySpan<byte> packed)
    {
        try
        {
            var json = Expand(packed);
            using (var document = JsonDocument.Parse(json))
            {
                if (!document.RootElement.TryGetProperty("format", out var format) || format.GetInt32() != SyncSnapshot.CurrentFormat)
                    return null;
            }
            return JsonSerializer.Deserialize<SyncSnapshot>(json, Json)
                ?? throw new SyncIntegrityException("The snapshot is empty.");
        }
        catch (Exception ex) when (ex is JsonException or InvalidDataException or InvalidOperationException or FormatException)
        {
            throw new SyncIntegrityException("The snapshot is malformed.", ex);
        }
    }

    private static byte[] PackJson<T>(T value)
    {
        var json = JsonSerializer.SerializeToUtf8Bytes(value, Json);
        using var compressed = new MemoryStream();
        using (var brotli = new BrotliStream(compressed, CompressionLevel.Optimal, leaveOpen: true))
            brotli.Write(json);

        var body = compressed.ToArray();
        var padded = new byte[PaddedLength(4 + body.Length)];
        BinaryPrimitives.WriteInt32BigEndian(padded, body.Length);
        body.CopyTo(padded, 4);
        return padded;
    }

    public static SyncChangeset Unpack(ReadOnlySpan<byte> packed)
    {
        try
        {
            return UnpackCore(packed);
        }
        catch (Exception ex) when (ex is JsonException or InvalidDataException)
        {
            throw new SyncIntegrityException("The changeset is malformed.", ex);
        }
    }

    private static SyncChangeset UnpackCore(ReadOnlySpan<byte> packed) =>
        JsonSerializer.Deserialize<SyncChangeset>(Expand(packed), Json)
            ?? throw new SyncIntegrityException("The changeset is empty.");

    private static byte[] Expand(ReadOnlySpan<byte> packed)
    {
        if (packed.Length < 4)
            throw new SyncIntegrityException("The changeset is too short.");
        var length = BinaryPrimitives.ReadInt32BigEndian(packed);
        if (length < 0 || length > packed.Length - 4)
            throw new SyncIntegrityException("The changeset length is invalid.");

        using var compressed = new MemoryStream(packed.Slice(4, length).ToArray());
        using var brotli = new BrotliStream(compressed, CompressionMode.Decompress);
        using var json = new MemoryStream();
        var buffer = new byte[81920];
        int read;
        while ((read = brotli.Read(buffer, 0, buffer.Length)) > 0)
        {
            // A few kilobytes of compressed data must not be able to claim gigabytes of memory.
            if (json.Length + read > MaxUnpackedBytes)
                throw new SyncIntegrityException("The changeset expands past the size limit.");
            json.Write(buffer, 0, read);
        }
        return json.ToArray();
    }

    /// <summary>An asset's bytes behind a length prefix, padded like a changeset. Images are not recompressed.</summary>
    public static byte[] PackBlob(ReadOnlySpan<byte> bytes)
    {
        var padded = new byte[PaddedLength(4 + bytes.Length)];
        BinaryPrimitives.WriteInt32BigEndian(padded, bytes.Length);
        bytes.CopyTo(padded.AsSpan(4));
        return padded;
    }

    public static byte[] UnpackBlob(ReadOnlySpan<byte> packed)
    {
        if (packed.Length < 4)
            throw new SyncIntegrityException("The blob is too short.");
        var length = BinaryPrimitives.ReadInt32BigEndian(packed);
        if (length < 0 || length > packed.Length - 4)
            throw new SyncIntegrityException("The blob length is invalid.");
        return packed.Slice(4, length).ToArray();
    }

    /// <summary>The largest sealed blob that can hold an asset of at most <paramref name="maxAssetBytes"/>.</summary>
    public static long MaxSealedBlobBytes(long maxAssetBytes) => PaddedLength(4 + (int)maxAssetBytes) + 128;

    /// <summary>PADME padding: at most 12 percent overhead, and the length leaks only a bucket.</summary>
    internal static int PaddedLength(int length)
    {
        if (length < 2)
            return length;
        var e = BitOperations.Log2((uint)length);
        var s = BitOperations.Log2((uint)e) + 1;
        var lastBits = e - s;
        var mask = (1 << lastBits) - 1;
        return (length + mask) & ~mask;
    }
}
