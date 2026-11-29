using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Proofing;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Proofing;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>The value is kept off the settings key allowlist because the generic endpoint cannot serve a list.</summary>
public sealed class PersonalDictionaryService : IPersonalDictionaryService
{
    public const string StorageKey = "Proofing.PersonalWords";

    public const string LegacyStorageKey = "Editor.SpellCheckCustomWordsByLanguage";

    private readonly ISettingsService _settings;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private List<PersonalWord>? _cache;
    private PersonalWordLookup? _lookup;

    public PersonalDictionaryService(ISettingsService settings)
    {
        _settings = settings;
    }

    /// <summary>The whole list is rewritten on each change so this cap bounds the write size.</summary>
    public int MaxWords => 5_000;

    public async Task<IReadOnlyList<PersonalWord>> ListAsync(CancellationToken ct)
    {
        await _gate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var words = await LoadAsync().ConfigureAwait(false);
            return [.. words.OrderByDescending(w => w.AddedAt)];
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task<PersonalWordAddResult> AddAsync(string word, string? language, CancellationToken ct)
    {
        var trimmed = (word ?? string.Empty).Trim();
        if (!ProofingTokenizer.IsCheckableWord(trimmed))
            return PersonalWordAddResult.NotCheckable;

        var scope = NormalizeLanguage(language);

        await _gate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var words = await LoadAsync().ConfigureAwait(false);
            if (words.Any(w => Matches(w, trimmed, scope)))
                return PersonalWordAddResult.AlreadyPresent;

            if (words.Count >= MaxWords)
                return PersonalWordAddResult.LimitReached;

            words.Add(new PersonalWord(trimmed, scope, DateTimeOffset.UtcNow));
            await PersistAsync(words).ConfigureAwait(false);
            return PersonalWordAddResult.Added;
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task RemoveAsync(string word, string? language, CancellationToken ct)
    {
        var trimmed = (word ?? string.Empty).Trim();
        if (trimmed.Length == 0)
            return;

        var scope = NormalizeLanguage(language);

        await _gate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var words = await LoadAsync().ConfigureAwait(false);
            if (words.RemoveAll(w => Matches(w, trimmed, scope)) > 0)
                await PersistAsync(words).ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task<PersonalWordLookup> LookupAsync(CancellationToken ct)
    {
        await _gate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var words = await LoadAsync().ConfigureAwait(false);
            return _lookup ??= new PersonalWordLookup(words);
        }
        finally
        {
            _gate.Release();
        }
    }

    /// <summary>Words compare in composed form so precomposed and combining spellings count as one.</summary>
    private static bool Matches(PersonalWord stored, string word, string? language) =>
        string.Equals(
            PersonalWordLookup.Normalize(stored.Word),
            PersonalWordLookup.Normalize(word),
            StringComparison.OrdinalIgnoreCase)
        && string.Equals(stored.Language, language, StringComparison.OrdinalIgnoreCase);

    private static string? NormalizeLanguage(string? language) =>
        string.IsNullOrWhiteSpace(language) ? null : language.Trim();

    /// <summary>Caller must hold the gate.</summary>
    private async Task<List<PersonalWord>> LoadAsync()
    {
        if (_cache is not null)
            return _cache;

        // A field added later must tolerate being absent from older rows.
        var stored = await _settings.GetAsync<List<PersonalWord>?>(StorageKey, null).ConfigureAwait(false);
        if (stored is not null)
        {
            _cache = [.. stored.Where(w => !string.IsNullOrWhiteSpace(w.Word))];
            return _cache;
        }

        _cache = await SeedFromLegacyAsync().ConfigureAwait(false);
        if (_cache.Count > 0)
            await PersistAsync(_cache).ConfigureAwait(false);

        return _cache;
    }

    /// <summary>The old key stays in place because it is the only copy of that data.</summary>
    private async Task<List<PersonalWord>> SeedFromLegacyAsync()
    {
        var legacy = await _settings
            .GetAsync<Dictionary<string, string[]>?>(LegacyStorageKey, null)
            .ConfigureAwait(false);
        if (legacy is null || legacy.Count == 0)
            return [];

        // Seeded entries take the migration time because the old shape had no timestamps.
        var now = DateTimeOffset.UtcNow;
        var seeded = new List<PersonalWord>();
        foreach (var (code, words) in legacy)
        {
            var scope = NormalizeLanguage(code);
            foreach (var word in words ?? [])
            {
                var trimmed = (word ?? string.Empty).Trim();
                if (trimmed.Length == 0)
                    continue;
                if (seeded.Count >= MaxWords)
                    return seeded;
                if (seeded.Any(w => Matches(w, trimmed, scope)))
                    continue;
                seeded.Add(new PersonalWord(trimmed, scope, now));
            }
        }

        return seeded;
    }

    /// <summary>Caller must hold the gate.</summary>
    private Task PersistAsync(List<PersonalWord> words)
    {
        _cache = words;
        _lookup = null;
        return _settings.SetAsync(StorageKey, words);
    }
}
