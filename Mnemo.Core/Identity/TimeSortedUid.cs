using System;
using System.Security.Cryptography;
using System.Text;

namespace Mnemo.Core.Identity;

/// <summary>The layout of the derived ids. It is a UUIDv7 whose random bits come from a hash.</summary>
internal static class TimeSortedUid
{
    /// <summary>
    /// 32 lowercase hex characters. The unix milliseconds of <paramref name="at"/> come first and then the hash of
    /// the canonical text.
    /// </summary>
    public static string From(string canonical, DateTimeOffset at)
    {
        Span<byte> hash = stackalloc byte[SHA256.HashSizeInBytes];
        SHA256.HashData(Encoding.UTF8.GetBytes(canonical), hash);

        Span<byte> bytes = stackalloc byte[16];
        var millis = (ulong)at.ToUnixTimeMilliseconds() & 0xFFFF_FFFF_FFFFUL;
        for (var i = 0; i < 6; i++)
            bytes[i] = (byte)(millis >> (8 * (5 - i)));

        bytes[6] = (byte)(0x70 | (hash[0] & 0x0F));
        bytes[7] = hash[1];
        bytes[8] = (byte)(0x80 | (hash[2] & 0x3F));
        hash[3..10].CopyTo(bytes[9..]);

        return Convert.ToHexStringLower(bytes);
    }
}
