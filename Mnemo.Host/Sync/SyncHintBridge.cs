using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Adapters;

namespace Mnemo.Host.Sync;

/// <summary>
/// Turns the change events of settings and mind maps into sync hints. The note, folder and flashcard stores send
/// hints themselves. Only settings that sync send hints. Resizing a window then does not start a run.
/// </summary>
public sealed class SyncHintBridge : IDisposable
{
    private readonly ISettingsService _settings;
    private readonly IMindmapService _maps;
    private readonly ISyncChangeHints _hints;

    public SyncHintBridge(ISettingsService settings, IMindmapService maps, ISyncChangeHints hints)
    {
        _settings = settings;
        _maps = maps;
        _hints = hints;
        _settings.SettingChanged += OnSettingChanged;
        _maps.Changed += OnMapChanged;
    }

    private void OnSettingChanged(object? sender, string key)
    {
        if (SettingsSyncAdapter.IsSynced(key))
            _hints.TryChanged(SettingsSyncAdapter.KindName, key);
    }

    private void OnMapChanged(object? sender, MindmapChangedEventArgs e) =>
        _hints.TryChanged(MindmapSyncAdapter.KindName, e.MapId);

    public void Dispose()
    {
        _settings.SettingChanged -= OnSettingChanged;
        _maps.Changed -= OnMapChanged;
    }
}
