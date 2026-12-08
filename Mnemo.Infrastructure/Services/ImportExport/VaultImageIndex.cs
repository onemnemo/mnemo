using System.Text;

namespace Mnemo.Infrastructure.Services.ImportExport;

/// <summary>
/// The images uploaded with a picked folder, keyed by their path inside it. A link is only ever matched against these
/// keys so no link can name a file that was not uploaded.
/// </summary>
public sealed class VaultImageIndex
{
    private readonly Dictionary<string, string> _byPath = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, List<string>> _byName = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Staged file to stored asset name, so an image linked by many notes is copied once.</summary>
    internal Dictionary<string, string> Stored { get; } = new(StringComparer.Ordinal);

    public VaultImageIndex(IEnumerable<(string RelativePath, string FilePath)> images)
    {
        foreach (var (relativePath, filePath) in images)
        {
            var key = Clean(relativePath);
            if (key is null || !_byPath.TryAdd(key, filePath))
                continue;

            var name = key[(key.LastIndexOf('/') + 1)..];
            if (!_byName.TryGetValue(name, out var paths))
                _byName[name] = paths = [];
            paths.Add(key);
        }
    }

    /// <summary>
    /// Tries the link relative to the note's folder, then from the top of the picked folder, then by file name anywhere
    /// in that folder. The shallowest of several matches wins. Null when nothing matches.
    /// </summary>
    public string? Find(string noteFolder, string link)
    {
        var decoded = Uri.UnescapeDataString(link);
        return FindExact(noteFolder, link) ?? (decoded == link ? null : FindExact(noteFolder, decoded));
    }

    private string? FindExact(string noteFolder, string link)
    {
        var target = link.Replace('\\', '/').Normalize(NormalizationForm.FormC);
        // A path on someone's disk is not a path in the folder.
        if (target.Contains(':') || target.StartsWith("//", StringComparison.Ordinal))
            return null;

        var folder = Clean(noteFolder) ?? string.Empty;
        var root = folder.Split('/')[0];
        var fromRoot = target.StartsWith('/');
        target = target.TrimStart('/');

        if (!fromRoot && Join(folder, target, root) is { } beside && _byPath.TryGetValue(beside, out var besideFile))
            return besideFile;
        if (Join(root, target, root) is { } atRoot && _byPath.TryGetValue(atRoot, out var rootFile))
            return rootFile;

        var name = target[(target.LastIndexOf('/') + 1)..];
        if (!_byName.TryGetValue(name, out var named))
            return null;

        var inRoot = named.Where(path => root.Length == 0 || path.StartsWith(root + "/", StringComparison.OrdinalIgnoreCase)).ToList();
        var suffix = "/" + target;
        var ending = inRoot.Where(path => ("/" + path).EndsWith(suffix, StringComparison.OrdinalIgnoreCase)).ToList();
        var best = (ending.Count > 0 ? ending : inRoot)
            .OrderBy(path => path.Count(c => c == '/'))
            .ThenBy(path => path, StringComparer.OrdinalIgnoreCase)
            .FirstOrDefault();
        return best is null ? null : _byPath[best];
    }

    private static string? Clean(string path) => Join(string.Empty, path.Replace('\\', '/').Normalize(NormalizationForm.FormC), string.Empty);

    private static string? Join(string folder, string path, string root)
    {
        var segments = folder.Split('/', StringSplitOptions.RemoveEmptyEntries).ToList();
        foreach (var segment in path.Split('/', StringSplitOptions.RemoveEmptyEntries))
        {
            if (segment == ".")
                continue;
            if (segment != "..")
                segments.Add(segment);
            else if (segments.Count > (root.Length == 0 ? 0 : 1))
                segments.RemoveAt(segments.Count - 1);
            else
                return null;
        }

        return segments.Count == 0 ? null : string.Join('/', segments);
    }
}
