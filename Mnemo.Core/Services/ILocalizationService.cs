using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace Mnemo.Core.Services;

public interface ILocalizationService
{
    string GetString(string key, string? ns = null);

    string T(string key, string? ns = null);

    /// <summary>False when no translations could be loaded.</summary>
    Task<bool> SetLanguageAsync(string languageCode, CancellationToken cancellationToken = default);

    Task<IEnumerable<Mnemo.Core.Models.LanguageManifest>> GetAvailableLanguagesAsync();

    string CurrentLanguage { get; }

    event EventHandler? LanguageChanged;
}
