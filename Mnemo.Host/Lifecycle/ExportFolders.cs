using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Services;

namespace Mnemo.Host.Lifecycle;

public static class ExportFolders
{
    public const string SettingKey = "App.ExportFolders";

    private const int Remembered = 4;

    public static string Fallback() =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Mnemo");

    public static async Task<IReadOnlyList<string>> ListAsync(ISettingsService settings)
    {
        var saved = await settings.GetAsync<string[]>(SettingKey, []).ConfigureAwait(false);
        var folders = saved.Where(path => !string.IsNullOrWhiteSpace(path)).ToList();
        // Not stored so the fallback follows the Documents folder if it moves.
        if (folders.Count == 0)
            folders.Add(Fallback());
        return folders;
    }

    public static async Task RememberAsync(ISettingsService settings, string path)
    {
        var clean = Normalize(path);
        if (clean.Length == 0)
            return;

        var saved = await settings.GetAsync<string[]>(SettingKey, []).ConfigureAwait(false);
        var next = new[] { clean }
            .Concat(saved.Where(existing =>
                !string.IsNullOrWhiteSpace(existing)
                && !string.Equals(Normalize(existing), clean, StringComparison.OrdinalIgnoreCase)))
            .Take(Remembered)
            .ToArray();

        await settings.SetAsync(SettingKey, next).ConfigureAwait(false);
    }

    // Trailing separators are dropped so one folder is one entry.
    private static string Normalize(string? path)
    {
        var trimmed = path?.Trim() ?? string.Empty;
        var clean = trimmed.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        // A drive root keeps its separator because `C:` alone means the current directory on that drive.
        return clean.EndsWith(':') ? trimmed : clean;
    }
}
