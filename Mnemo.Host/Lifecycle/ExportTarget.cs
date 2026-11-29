using System;
using System.IO;

namespace Mnemo.Host.Lifecycle;

public sealed record ExportTarget(string Directory, string FullPath)
{
    // Every save route trusts this path because a grant is minted only for what it returns.
    public static bool TryResolvePath(
        string? path,
        string? requiredExtension,
        out ExportTarget? target,
        out string error)
    {
        target = null;

        var trimmed = path?.Trim() ?? string.Empty;
        if (trimmed.Length == 0 || !Path.IsPathFullyQualified(trimmed))
        {
            error = "invalid_directory";
            return false;
        }

        var name = Path.GetFileName(trimmed);
        if (name.Length == 0 || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
        {
            error = "invalid_file_name";
            return false;
        }

        var folder = Path.GetFullPath(Path.GetDirectoryName(trimmed) ?? string.Empty);
        var parent = Path.GetDirectoryName(folder);
        // Fully qualified because the Directory property hides the type name here.
        if (!System.IO.Directory.Exists(folder) && (parent is null || !System.IO.Directory.Exists(parent)))
        {
            error = "missing_directory";
            return false;
        }

        if (!string.IsNullOrEmpty(requiredExtension) && !name.EndsWith(requiredExtension, StringComparison.OrdinalIgnoreCase))
            name += requiredExtension;

        target = new ExportTarget(folder, Path.Combine(folder, name));
        error = string.Empty;
        return true;
    }
}
