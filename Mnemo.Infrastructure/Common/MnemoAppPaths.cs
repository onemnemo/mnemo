using System;
using System.IO;

namespace Mnemo.Infrastructure.Common;

public static class MnemoAppPaths
{
    private const string ProductFolderName = "Mnemo";

    public static IReadOnlyList<string> ManagedProfileDirectoryNames { get; } =
        ["avatar", "images", "image-assets", "note-assets", "mindmap-assets", "chat-attachments"];

    public const string ImagesFoldedMarkerName = ".duplicates-folded";

    /// <summary>Overrides the whole data root so a second instance can run on its own profile.</summary>
    public const string DataDirEnvironmentVariable = "MNEMO_DATA_DIR";

    public static string GetLocalUserDataRoot()
        => ResolveDataRoot(
            Environment.GetEnvironmentVariable(DataDirEnvironmentVariable),
            GetLocalApplicationData());

    public static string ResolveDataRoot(string? overrideRoot, string localApplicationData)
    {
        if (!string.IsNullOrWhiteSpace(overrideRoot))
            return Path.GetFullPath(overrideRoot);

        return Path.Combine(localApplicationData, ProductFolderName);
    }

    /// <summary>Ignores the data root override. Always returns the shipped location.</summary>
    public static string GetLocalApplicationData()
    {
        var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if (string.IsNullOrWhiteSpace(localAppData))
            localAppData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);

        return localAppData;
    }

    /// <summary>
    /// Returns the directory sync keeps its state, settings and secrets in: <c>%LocalAppData%\Mnemo\sync\</c>.
    /// Not a managed profile directory, so a backup never carries it.
    /// </summary>
    public static string GetSyncDirectory()
        => Path.Combine(GetLocalUserDataRoot(), SyncDirectoryName);

    public const string SyncDirectoryName = "sync";

    public static string GetLocalUserDataFile(string fileName)
        => Path.Combine(GetLocalUserDataRoot(), fileName);

    /// <summary>Every log writer and the folder endpoint must share this path.</summary>
    public static string GetLogsDirectory()
        => Path.Combine(GetLocalUserDataRoot(), "logs");

    public static string GetImagesDirectory()
        => Path.Combine(GetLocalUserDataRoot(), "images");

    public static string GetImageAssetsDirectory()
        => Path.Combine(GetLocalUserDataRoot(), "image-assets");

    public static string GetAvatarDirectory()
        => Path.Combine(GetLocalUserDataRoot(), "avatar");

    /// <summary>Kept apart from the images folder so a notes-only cleanup can tell which files are safe to remove.</summary>
    public static string GetNoteAssetsDirectory()
        => Path.Combine(GetLocalUserDataRoot(), "note-assets");

    /// <summary>Older mindmap images stay in the shared images folder and are still read from there.</summary>
    public static string GetMindmapAssetsDirectory()
        => Path.Combine(GetLocalUserDataRoot(), "mindmap-assets");

    /// <summary>Only managed copies may be deleted. User-selected paths never are.</summary>
    public static bool IsPathUnderImagesDirectory(string absolutePath)
        => IsPathUnderDirectory(absolutePath, GetImagesDirectory());

    public static bool IsPathUnderNoteAssetsDirectory(string absolutePath)
        => IsPathUnderDirectory(absolutePath, GetNoteAssetsDirectory());

    public static bool IsPathUnderMindmapAssetsDirectory(string absolutePath)
        => IsPathUnderDirectory(absolutePath, GetMindmapAssetsDirectory());

    public static bool IsPathUnder(string absolutePath, string directory)
        => IsPathUnderDirectory(absolutePath, directory);

    /// <summary>Drive letter and UNC paths count even where .NET does not treat them as rooted.</summary>
    public static bool IsStoredAbsolutePath(string path)
        => !string.IsNullOrEmpty(path)
           && (Path.IsPathRooted(path)
               || (path.Length >= 3 && char.IsAsciiLetter(path[0]) && path[1] == ':' && path[2] is '\\' or '/')
               || path.StartsWith("\\\\", StringComparison.Ordinal));

    public static string StoredFileName(string path)
        => path.Trim().Split('\\', '/')[^1];

    /// <summary>A stored path from another machine or user falls back to its file name in the managed folders.</summary>
    public static string? ResolveStoredImagePath(string storedPath, string imagesDirectory, string noteAssetsDirectory)
    {
        if (string.IsNullOrWhiteSpace(storedPath))
            return null;

        if ((IsPathUnderDirectory(storedPath, imagesDirectory) || IsPathUnderDirectory(storedPath, noteAssetsDirectory))
            && File.Exists(storedPath))
            return Path.GetFullPath(storedPath);

        // Split on both separators because .NET on macOS and Linux does not split a Windows path.
        var name = StoredFileName(storedPath);
        if (name.Length == 0 || name is "." or ".." || name.Contains(':') || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
            return null;

        foreach (var directory in new[] { imagesDirectory, noteAssetsDirectory })
        {
            var candidate = Path.Combine(directory, name);
            if (File.Exists(candidate))
                return candidate;
        }

        return null;
    }

    public static string? ResolveStoredImagePath(string storedPath)
        => ResolveStoredImagePath(storedPath, GetImagesDirectory(), GetNoteAssetsDirectory());

    private static bool IsPathUnderDirectory(string absolutePath, string directory)
    {
        if (string.IsNullOrWhiteSpace(absolutePath))
            return false;

        try
        {
            var fullFile = Path.GetFullPath(absolutePath);
            var dir = Path.GetFullPath(directory);
            if (fullFile.Length <= dir.Length)
                return false;
            if (!fullFile.StartsWith(dir, StringComparison.OrdinalIgnoreCase))
                return false;
            var sep = fullFile[dir.Length];
            return sep == Path.DirectorySeparatorChar || sep == Path.AltDirectorySeparatorChar;
        }
        catch
        {
            return false;
        }
    }
}

