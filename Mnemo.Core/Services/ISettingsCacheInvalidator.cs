namespace Mnemo.Core.Services;

/// <summary>
/// Tells the settings service that a stored value was changed behind its back, for example by sync.
/// The cached copy is dropped and <see cref="ISettingsService.SettingChanged"/> is raised, so open
/// views and the next read see the stored value.
/// </summary>
public interface ISettingsCacheInvalidator
{
    void Invalidate(string key);
}
