using System;
using System.Collections.Concurrent;
using System.Threading.Tasks;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services;

public class SettingsService : ISettingsService, ISettingsCacheInvalidator
{
    private readonly IStorageProvider _storage;
    private readonly ConcurrentDictionary<string, object?> _cache = new();

    public event EventHandler<string>? SettingChanged;

    public SettingsService(IStorageProvider storage)
    {
        _storage = storage;
    }

    public void Invalidate(string key)
    {
        _cache.TryRemove(key, out _);
        SettingChanged?.Invoke(this, key);
    }

    public async Task<T> GetAsync<T>(string key, T defaultValue = default!)
    {
        if (_cache.TryGetValue(key, out var cachedValue))
        {
            return cachedValue is T typedValue ? typedValue : defaultValue;
        }

        var result = await _storage.LoadAsync<T>(key).ConfigureAwait(false);

        // Success with false or 0 is not missing. Only a null or absent key uses the default.
        if (!result.IsSuccess || result.Value is null)
            return defaultValue;

        _cache[key] = result.Value;
        return result.Value;
    }

    /// <summary>Returns true on read failure so default initialization cannot overwrite unreadable settings.</summary>
    public async Task<bool> ExistsAsync(string key)
    {
        if (_cache.TryGetValue(key, out var cached))
            return cached is not null;

        // Loads as object so the typed cache never holds a JsonElement.
        var stored = await _storage.LoadAsync<object>(key).ConfigureAwait(false);
        if (stored.IsSuccess)
            return stored.Value is not null;

        return stored.Exception is not null;
    }

    /// <summary>Updates the cache and raises the change event only after a successful write. Throws on failure so a request cannot reply 200 to a lost write.</summary>
    public async Task SetAsync<T>(string key, T value)
    {
        var result = await _storage.SaveAsync(key, value).ConfigureAwait(false);
        if (!result.IsSuccess)
        {
            throw new InvalidOperationException(
                result.ErrorMessage ?? $"Could not save the setting '{key}'.",
                result.Exception);
        }

        _cache[key] = value;
        SettingChanged?.Invoke(this, key);
    }
}

