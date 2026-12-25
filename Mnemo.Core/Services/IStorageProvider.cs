using System;
using System.Text.Json;
using System.Threading.Tasks;
using Mnemo.Core.Models;

namespace Mnemo.Core.Services;

public interface IStorageProvider
{
    Task<Result> SaveAsync<T>(string key, T data);

    /// <summary>A missing key fails without an exception. SettingsService.ExistsAsync relies on that difference.</summary>
    Task<Result<T?>> LoadAsync<T>(string key);

    Task<Result> DeleteAsync(string key);

    /// <summary>
    /// Saves <paramref name="value"/> only if <paramref name="unchanged"/> accepts the stored value. A null value
    /// deletes the key. The check gets null when nothing is stored. The check and the write are one transaction. The
    /// result is false when it refused.
    /// </summary>
    Task<Result<bool>> ReplaceAsync(string key, JsonElement? value, Func<JsonElement?, bool> unchanged);
}

