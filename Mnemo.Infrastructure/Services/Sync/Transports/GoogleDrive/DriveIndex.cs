using System.Text.Json;

namespace Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;

/// <summary>One file in the app data folder.</summary>
internal sealed record DriveFile(string Id, string Name, long Size, string Created);

/// <summary>
/// The names in the app data folder and their file ids, kept current from the changes feed so a
/// listing costs one small request instead of a walk over every file. Drive allows several files
/// with one name, and the oldest counts as the real one.
/// </summary>
internal sealed class DriveIndex
{
    private readonly Dictionary<string, DriveFile> _byId = new(StringComparer.Ordinal);
    private readonly Dictionary<string, List<DriveFile>> _byName = new(StringComparer.Ordinal);

    public string? PageToken { get; set; }

    public bool Loaded => PageToken is not null;

    public void Clear()
    {
        _byId.Clear();
        _byName.Clear();
        PageToken = null;
    }

    public void Upsert(DriveFile file)
    {
        Remove(file.Id);
        _byId[file.Id] = file;
        if (!_byName.TryGetValue(file.Name, out var list))
            _byName[file.Name] = list = new List<DriveFile>();
        list.Add(file);
    }

    public void Remove(string id)
    {
        if (!_byId.Remove(id, out var old))
            return;
        if (_byName.TryGetValue(old.Name, out var list))
        {
            list.RemoveAll(f => f.Id == id);
            if (list.Count == 0)
                _byName.Remove(old.Name);
        }
    }

    public IReadOnlyList<DriveFile> Named(string name) =>
        _byName.TryGetValue(name, out var list) ? Ordered(list) : Array.Empty<DriveFile>();

    public IEnumerable<DriveFile> Listed(string prefix, string? after)
    {
        foreach (var (name, list) in _byName)
        {
            if (!name.StartsWith(prefix, StringComparison.Ordinal)
                || (after is not null && string.CompareOrdinal(name, after) <= 0))
                continue;
            yield return Ordered(list)[0];
        }
    }

    internal static List<DriveFile> Ordered(List<DriveFile> files) =>
        files.OrderBy(f => f.Created, StringComparer.Ordinal).ThenBy(f => f.Id, StringComparer.Ordinal).ToList();

    public static DriveFile? ReadFile(JsonElement element)
    {
        if (!element.TryGetProperty("id", out var id) || !element.TryGetProperty("name", out var name))
            return null;
        var size = element.TryGetProperty("size", out var s) && long.TryParse(s.GetString(), out var parsed) ? parsed : 0;
        var created = element.TryGetProperty("createdTime", out var c) ? c.GetString() ?? "" : "";
        return new DriveFile(id.GetString()!, name.GetString()!, size, created);
    }
}
