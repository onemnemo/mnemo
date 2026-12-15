using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Enums;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Composition;
using Mnemo.Host.I18n;

namespace Mnemo.Host.Tests.I18n;

internal sealed class ServedTranslationBundle
{
    internal static readonly string[] Cultures = ["en", "de", "es", "fr", "ja", "nb"];

    private static readonly Lazy<IReadOnlyList<ITranslationSource>> ComposedSources = new(Compose);

    private readonly FailureLog _failures = new();
    private readonly TranslationBundleService _service;

    internal ServedTranslationBundle(IReadOnlyList<ITranslationSource> sources)
        => _service = new TranslationBundleService(sources, new StubLocalization(), _failures);

    internal static IReadOnlyList<ITranslationSource> RegisteredSources => ComposedSources.Value;

    internal static ServedTranslationBundle FromHostComposition() => new(RegisteredSources);

    internal IReadOnlyList<string> SourceFailures => _failures.Messages;

    internal Task<IReadOnlyDictionary<string, Dictionary<string, string>>> LoadAsync(string culture)
        => _service.GetBundleAsync(culture);

    private static IReadOnlyList<ITranslationSource> Compose()
    {
        var modules = HostComposition.DiscoverModules(out var failures);
        if (failures.Count > 0)
            throw new InvalidOperationException("Module discovery failed: " + string.Join("; ", failures));

        var services = new ServiceCollection();
        HostComposition.AddMnemoBackend(services, modules);
        using var provider = services.BuildServiceProvider();
        return provider.GetRequiredService<IReadOnlyList<ITranslationSource>>();
    }

    private sealed class FailureLog : ILoggerService
    {
        private readonly List<string> _messages = [];

        internal IReadOnlyList<string> Messages
        {
            get
            {
                lock (_messages)
                    return _messages.ToArray();
            }
        }

        public void Log(LogLevel level, string category, string message, Exception? exception = null)
        {
            lock (_messages)
                _messages.Add(exception is null ? message : $"{message} ({exception.Message})");
        }
    }

    private sealed class StubLocalization : ILocalizationService
    {
        public string CurrentLanguage => "en";
        public event EventHandler? LanguageChanged { add { } remove { } }
        public string GetString(string key, string? ns = null) => key;
        public string T(string key, string? ns = null) => key;
        public Task<bool> SetLanguageAsync(string languageCode, CancellationToken cancellationToken = default)
            => Task.FromResult(true);
        public Task<IEnumerable<LanguageManifest>> GetAvailableLanguagesAsync()
            => Task.FromResult<IEnumerable<LanguageManifest>>([]);
    }
}
