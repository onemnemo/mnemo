using Mnemo.Core.Services;

namespace Mnemo.Host.Lifecycle;

public sealed class LegacyInstallWarning
{
    // Left out of the settings registry so the SPA never reads it.
    public const string ShownSettingKey = "App.LegacyInstallWarningShown";

    private readonly ISettingsService _settings;
    private readonly Func<bool> _isLegacyInstallPresent;

    public LegacyInstallWarning(ISettingsService settings, Func<bool>? isLegacyInstallPresent = null)
    {
        _settings = settings;
        _isLegacyInstallPresent = isLegacyInstallPresent ?? (() => LegacyInstallDetector.IsPresent());
    }

    // The flag is never cleared so later calls return false.
    public async Task<bool> ShouldWarnAsync(CancellationToken cancellationToken = default)
    {
        if (!_isLegacyInstallPresent())
            return false;

        var alreadyShown = await _settings.GetAsync(ShownSettingKey, false).ConfigureAwait(false);
        if (alreadyShown)
            return false;

        cancellationToken.ThrowIfCancellationRequested();
        await _settings.SetAsync(ShownSettingKey, true).ConfigureAwait(false);
        return true;
    }
}
