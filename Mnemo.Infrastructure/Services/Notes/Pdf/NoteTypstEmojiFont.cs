using System;
using System.IO;

namespace Mnemo.Infrastructure.Services.Notes.Pdf;

/// <summary>The system's colour emoji font, borrowed because none is bundled.</summary>
public static class NoteTypstEmojiFont
{
    private static readonly Lazy<string?> Staged = new(() => Stage(SystemFontPath(), DefaultCacheFolder()));

    /// <summary>The folder holding one reused copy of the font, or null when there is none to use.</summary>
    public static string? EnsureStaged() => Staged.Value;

    internal static string? SystemFontPath()
    {
        var windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        string[] candidates =
        [
            Path.Combine(windows, "Fonts", "seguiemj.ttf"),
            "/System/Library/Fonts/Apple Color Emoji.ttc",
            "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf",
            "/usr/share/fonts/noto/NotoColorEmoji.ttf",
            "/usr/share/fonts/google-noto-emoji/NotoColorEmoji.ttf",
            "/usr/share/fonts/google-noto-color-emoji-fonts/Noto-COLRv1.ttf",
        ];
        foreach (var candidate in candidates)
        {
            if (candidate.Length > 0 && File.Exists(candidate))
                return candidate;
        }
        return null;
    }

    // Typst reads font folders, not files, and the copy is made once.
    internal static string? Stage(string? source, string cacheFolder)
    {
        if (source is null)
            return null;

        try
        {
            Directory.CreateDirectory(cacheFolder);
            var target = Path.Combine(cacheFolder, Path.GetFileName(source));
            if (!File.Exists(target) || new FileInfo(target).Length != new FileInfo(source).Length)
                File.Copy(source, target, overwrite: true);
            return cacheFolder;
        }
        catch (IOException)
        {
            return null;
        }
        catch (UnauthorizedAccessException)
        {
            return null;
        }
    }

    private static string DefaultCacheFolder() =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Mnemo", "typst-emoji-font");
}
