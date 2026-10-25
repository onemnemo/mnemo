using System.Text.Json;

namespace Mnemo.Infrastructure.Services.Sync.Setup;

/// <summary>Reads and writes <see cref="SyncConfig"/> as one file, replaced whole so a crash leaves the old or the new copy.</summary>
public sealed class SyncConfigStore
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    private readonly string _path;

    public SyncConfigStore(string syncDirectory)
    {
        _path = Path.Combine(syncDirectory, SyncFiles.ConfigFileName);
    }

    public bool Exists => File.Exists(_path);

    /// <summary>The saved config, or the default (sync off) when there is none or it cannot be read.</summary>
    public SyncConfig Load()
    {
        if (!File.Exists(_path))
            return new SyncConfig();
        try
        {
            return JsonSerializer.Deserialize<SyncConfig>(File.ReadAllText(_path), Json) ?? new SyncConfig();
        }
        catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException)
        {
            return new SyncConfig();
        }
    }

    public void Save(SyncConfig config)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(_path)!);
        var temp = _path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        File.WriteAllText(temp, JsonSerializer.Serialize(config, Json));
        File.Move(temp, _path, overwrite: true);
    }
}
