using System.Text.Json;

namespace Mnemo.Sync.Setup;

/// <summary>
/// Reads and writes <see cref="SyncConfig"/> as one file. The file is replaced whole so a crash leaves the old or the
/// new copy.
/// </summary>
public sealed class SyncConfigStore
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    private readonly string _path;

    public SyncConfigStore(string syncDirectory)
    {
        _path = Path.Combine(syncDirectory, SyncFiles.ConfigFileName);
    }

    /// <summary>
    /// The saved config. Sync is off in the default. It is used when there is no file or it cannot be read.
    /// </summary>
    public SyncConfig Load()
    {
        try
        {
            return Read();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return new SyncConfig();
        }
    }

    /// <summary>
    /// Like <see cref="Load"/> but throws when the file exists and cannot be opened because it may still say that
    /// sync is on.
    /// </summary>
    internal SyncConfig Read()
    {
        if (!File.Exists(_path))
            return new SyncConfig();
        try
        {
            return JsonSerializer.Deserialize<SyncConfig>(File.ReadAllText(_path), Json) ?? new SyncConfig();
        }
        catch (JsonException)
        {
            return new SyncConfig();
        }
    }

    public void Save(SyncConfig config) =>
        AtomicFile.Write(_path, JsonSerializer.SerializeToUtf8Bytes(config, Json));
}
