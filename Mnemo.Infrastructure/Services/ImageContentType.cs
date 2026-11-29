using System;

namespace Mnemo.Infrastructure.Services;

/// <summary>Types come from the bytes. Anki stores media as numbers, not names.</summary>
public static class ImageContentType
{
    public const long MaxImageBytes = 20L * 1024 * 1024;

    /// <summary>An SVG can open with a byte order mark and blank lines.</summary>
    public const int HeaderBytes = 64;

    public static string? DetectExtension(ReadOnlySpan<byte> header)
    {
        if (StartsWith(header, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))
            return ".png";
        if (StartsWith(header, [0xFF, 0xD8, 0xFF]))
            return ".jpg";
        if (StartsWith(header, "GIF87a"u8) || StartsWith(header, "GIF89a"u8))
            return ".gif";
        if (header.Length >= 12 && StartsWith(header, "RIFF"u8) && header.Slice(8, 4).SequenceEqual("WEBP"u8))
            return ".webp";
        if (StartsWith(header, "BM"u8))
            return ".bmp";
        if (LooksLikeXml(header))
            return ".svg";
        return null;
    }

    private static bool LooksLikeXml(ReadOnlySpan<byte> header)
    {
        if (StartsWith(header, [0xEF, 0xBB, 0xBF]))
            header = header[3..];
        var start = 0;
        while (start < header.Length && header[start] is (byte)' ' or (byte)'\t' or (byte)'\r' or (byte)'\n')
            start++;
        var rest = header[start..];
        return StartsWith(rest, "<?xml"u8) || StartsWith(rest, "<svg"u8) || StartsWith(rest, "<!--"u8) || StartsWith(rest, "<!DOCTYPE"u8);
    }

    public static bool Matches(ReadOnlySpan<byte> header, string? extension)
    {
        if (string.IsNullOrEmpty(extension))
            return false;
        var detected = DetectExtension(header);
        return detected is not null
            && string.Equals(detected, Canonical(extension), StringComparison.OrdinalIgnoreCase);
    }

    private static string Canonical(string extension) =>
        string.Equals(extension, ".jpeg", StringComparison.OrdinalIgnoreCase) ? ".jpg" : extension;

    private static bool StartsWith(ReadOnlySpan<byte> header, ReadOnlySpan<byte> signature) =>
        header.Length >= signature.Length && header[..signature.Length].SequenceEqual(signature);
}
