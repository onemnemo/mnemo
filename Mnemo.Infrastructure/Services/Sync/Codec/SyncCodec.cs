using System.Buffers.Binary;
using System.IO.Compression;
using System.Numerics;
using System.Text.Json;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Crypto;

namespace Mnemo.Infrastructure.Services.Sync.Codec;

/// <summary>
/// Turns a changeset into the bytes that get encrypted: JSON, compressed, then padded so the
/// stored size only reveals a size bucket.
/// </summary>
public static class SyncCodec
{
    /// <summary>The largest changeset body accepted after decompression.</summary>
    public const int MaxUnpackedBytes = 256 * 1024 * 1024;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static byte[] Pack(SyncChangeset changeset)
    {
        var json = JsonSerializer.SerializeToUtf8Bytes(changeset, Json);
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

    private static SyncChangeset UnpackCore(ReadOnlySpan<byte> packed)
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
        return JsonSerializer.Deserialize<SyncChangeset>(json.ToArray(), Json)
            ?? throw new SyncIntegrityException("The changeset is empty.");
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

    /// <summary>The largest sealed blob that can hold an image within the app's size limit.</summary>
    public static long MaxSealedBlobBytes => PaddedLength(4 + (int)ImageContentType.MaxImageBytes) + 128;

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
