namespace Mnemo.Core.Services;

/// <summary>
/// Tells the settings service that a stored value was changed without it. Sync does this. The service drops its
/// cached copy and raises <see cref="ISettingsService.SettingChanged"/> so open views read the stored value.
/// </summary>
public interface ISettingsCacheInvalidator
{
    void Invalidate(string key);
}
