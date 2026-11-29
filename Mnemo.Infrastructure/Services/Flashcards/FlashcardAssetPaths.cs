using System;
using System.Collections.Generic;
using System.IO;

namespace Mnemo.Infrastructure.Services.Flashcards;

/// <summary>Differing separators or casing name one file on Windows so both sides are normalised.</summary>
internal static class FlashcardAssetPaths
{
    public static StringComparer Comparer => StringComparer.OrdinalIgnoreCase;

    public static string? Normalize(string? path)
    {
        if (string.IsNullOrWhiteSpace(path))
            return null;

        return path.Trim().Replace(Path.AltDirectorySeparatorChar, Path.DirectorySeparatorChar);
    }

    public static void Add(HashSet<string> paths, string? path)
    {
        if (Normalize(path) is { } normalized)
            paths.Add(normalized);
    }
}
