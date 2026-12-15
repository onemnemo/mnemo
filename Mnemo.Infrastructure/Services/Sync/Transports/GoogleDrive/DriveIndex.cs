using System.Text.Json;

namespace Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;

/// <summary>One file in the app data folder.</summary>
internal sealed record DriveFile(string Id, string Name, long Size, string Created);

/// <summary>
/// The names in the app data folder and their file ids, kept current from the changes feed so a
/// listing costs one small request instead of a walk over every file. Drive allows several files
/// with one name, and the oldest counts as the real one. A file this device created stays pinned
/// until the feed reports it, so a late feed or a lagging walk never hides this device's own writes.
/// </summary>
internal sealed class DriveIndex
{
    private const int SnapshotFormat = 1;

    private readonly Dictionary<string, DriveFile> _byId = new(StringComparer.Ordinal);
    private readonly Dictionary<string, List<DriveFile>> _byName = new(StringComparer.Ordinal);
    private readonly HashSet<string> _pinned = new(StringComparer.Ordinal);
    private string? _pageToken;

    public string? PageToken
    {
        get => _pageToken;
        set
        {
            if (_pageToken != value)
                Version++;
            _pageToken = value;
        }
    }

    public bool Loaded => PageToken is not null;

    /// <summary>Grows on every change, so a saved copy can tell whether it is behind.</summary>
    public long Version { get; private set; }

    /// <summary>Forgets everything the feed and the walk said. Pinned files stay.</summary>
    public void Clear()
    {
        var pinned = _pinned.Select(id => _byId[id]).ToList();
        Reset();
        foreach (var file in pinned)
            Pin(file);
    }

    /// <summary>Forgets everything, pinned files too.</summary>
    public void Reset()
    {
        _byId.Clear();
        _byName.Clear();
        _pinned.Clear();
        PageToken = null;
        Version++;
    }

    public void Upsert(DriveFile file)
    {
        RemoveCore(file.Id);
        _byId[file.Id] = file;
        if (!_byName.TryGetValue(file.Name, out var list))
            _byName[file.Name] = list = new List<DriveFile>();
        list.Add(file);
        Version++;
    }

    /// <summary>Records a file this device just created.</summary>
    public void Pin(DriveFile file)
    {
        Upsert(file);
        _pinned.Add(file.Id);
    }

    /// <summary>The feed spoke about this file, so it no longer needs to be held.</summary>
    public void Settle(string id) => _pinned.Remove(id);

    /// <summary>
    /// After a whole walk: a pinned file the walk saw is settled, and one it missed although it was
    /// created before <paramref name="createdBefore"/> is taken to be gone. Lag lasts seconds, not that long.
    /// </summary>
    public void ReleasePins(IReadOnlySet<string> walked, DateTimeOffset createdBefore)
    {
        foreach (var id in _pinned.ToList())
        {
            if (walked.Contains(id))
            {
                _pinned.Remove(id);
                continue;
            }
            if (DateTimeOffset.TryParse(_byId[id].Created, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal, out var created)
                && created < createdBefore)
                Remove(id);
        }
    }

    public void Remove(string id)
    {
        _pinned.Remove(id);
        if (RemoveCore(id))
            Version++;
    }

    private bool RemoveCore(string id)
    {
        if (!_byId.Remove(id, out var old))
            return false;
        if (_byName.TryGetValue(old.Name, out var list))
        {
            list.RemoveAll(f => f.Id == id);
            if (list.Count == 0)
                _byName.Remove(old.Name);
        }
        return true;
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

    /// <summary>The index and its feed position as text, for the cache.</summary>
    public string Snapshot(string account) =>
        JsonSerializer.Serialize(new Saved(
            SnapshotFormat,
            account,
            PageToken,
            _byId.Values.Select(f => new SavedFile(f.Id, f.Name, f.Size, f.Created, _pinned.Contains(f.Id))).ToList<SavedFile?>()));

    /// <summary>Loads a snapshot of the same account. Returns false, changing nothing, for anything else.</summary>
    public bool TryRestore(string text, string account)
    {
        Saved? saved;
        try
        {
            saved = JsonSerializer.Deserialize<Saved>(text);
        }
        catch (JsonException)
        {
            return false;
        }
        if (saved is null || saved.Format != SnapshotFormat || saved.Account != account || saved.PageToken is not { Length: > 0 } || saved.Files is null
            || saved.Files.Any(f => f is null || f.Id is null || f.Name is null))
            return false;

        Reset();
        foreach (var file in saved.Files.OfType<SavedFile>())
        {
            var drive = new DriveFile(file.Id!, file.Name!, file.Size, file.Created ?? "");
            if (file.Pinned)
                Pin(drive);
            else
                Upsert(drive);
        }
        PageToken = saved.PageToken;
        return true;
    }

    private sealed record Saved(int Format, string? Account, string? PageToken, List<SavedFile?>? Files);

    private sealed record SavedFile(string? Id, string? Name, long Size, string? Created, bool Pinned);
}
