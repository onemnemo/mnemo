using System;
using System.Threading.Tasks;

namespace Mnemo.Core.Services;

public interface ISettingsService
{
    Task<T> GetAsync<T>(string key, T defaultValue = default!);

    Task SetAsync<T>(string key, T value);

    /// <summary>Read failures return true so default initialization cannot overwrite an unreadable choice.</summary>
    Task<bool> ExistsAsync(string key);

    event EventHandler<string> SettingChanged;
}

