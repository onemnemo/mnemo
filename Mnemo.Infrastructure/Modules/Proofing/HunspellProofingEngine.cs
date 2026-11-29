using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Enums;
using Mnemo.Core.Models.Proofing;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Proofing;
using WeCantSpell.Hunspell;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>A failed read stays cached so a broken dictionary is not retried.</summary>
public sealed class HunspellProofingEngine : IProofingEngine
{
    public const int MaxSuggestions = 8;

    private const string SpellingKind = "spelling";
    private const string ErrorTone = "error";
    private const string LogCategory = "Proofing";

    private readonly ProofingDictionaryCatalog _catalog;
    private readonly ILoggerService _logger;
    private readonly Func<string, string, WordList> _readWordList;
    private readonly ConcurrentDictionary<string, Lazy<Task<WordList?>>> _loads =
        new(StringComparer.OrdinalIgnoreCase);

    public HunspellProofingEngine(
        ProofingDictionaryCatalog catalog,
        ILoggerService logger,
        Func<string, string, WordList>? readWordList = null)
    {
        _catalog = catalog;
        _logger = logger;
        _readWordList = readWordList ?? ((dictionary, affix) => WordList.CreateFromFiles(dictionary, affix));
    }

    public string Id => "hunspell";

    public IReadOnlyList<string> Languages => _catalog.InstalledLanguages;

    public int Priority(string language) =>
        _catalog.Find(language)?.Source == ProofingLanguageSource.Imported ? ProofingEnginePriorities.Imported : ProofingEnginePriorities.Bundled;

    public string SourceOf(string language) =>
        _catalog.Find(language)?.Source ?? ProofingLanguageSource.Bundled;

    public void Evict(string language) => _loads.TryRemove(language, out _);

    public bool IsReady(string language) =>
        _loads.TryGetValue(language, out var load)
        && load.IsValueCreated
        && load.Value is { IsCompletedSuccessfully: true, Result: not null };

    public bool HasFailed(string language) =>
        _loads.TryGetValue(language, out var load)
        && load.IsValueCreated
        && load.Value is { IsCompletedSuccessfully: true, Result: null };

    public async ValueTask<IReadOnlyList<ProofingIssue>> CheckAsync(string language, string text, CancellationToken ct)
    {
        // The load runs before the empty text return because an empty check warms a language.
        var words = await LoadAsync(language, ct).ConfigureAwait(false);
        if (words is null || string.IsNullOrEmpty(text))
            return [];

        var tokens = ProofingTokenizer.Tokenize(text, ct);
        if (tokens.Count == 0)
            return [];

        var issues = new List<ProofingIssue>();
        foreach (var token in tokens)
        {
            ct.ThrowIfCancellationRequested();

            var word = text[token.Start..token.End];
            if (words.Check(ProofingText.Composed(word)))
                continue;

            issues.Add(new ProofingIssue(
                token.Start,
                token.End,
                word,
                SpellingKind,
                ErrorTone,
                RuleId: null,
                TitleKey: null,
                MessageKey: null,
                Fixes: []));
        }

        return issues;
    }

    public async ValueTask<IReadOnlyList<ProofingFix>> SuggestAsync(
        string language,
        ProofingIssue issue,
        string text,
        CancellationToken ct)
    {
        var words = await LoadAsync(language, ct).ConfigureAwait(false);
        if (words is null || string.IsNullOrEmpty(issue.Text))
            return [];

        // Suggest runs on the thread pool. It is about six thousand times slower than a check.
        var word = ProofingText.Composed(issue.Text);
        var suggestions = await Task.Run(
            () => words.Suggest(word).Take(MaxSuggestions).ToArray(),
            ct).ConfigureAwait(false);

        return [.. suggestions.Select(s => new ProofingFix(s, null))];
    }

    private async Task<WordList?> LoadAsync(string language, CancellationToken ct)
    {
        var entry = _catalog.Find(language);
        if (entry is not { Installed: true, AffixPath: not null, DictionaryPath: not null })
            return null;

        var load = _loads.GetOrAdd(
            entry.Id,
            id => new Lazy<Task<WordList?>>(() => Task.Run(() => Read(id, entry.DictionaryPath!, entry.AffixPath!))));

        return await load.Value.WaitAsync(ct).ConfigureAwait(false);
    }

    private WordList? Read(string id, string dictionaryPath, string affixPath)
    {
        try
        {
            var words = _readWordList(dictionaryPath, affixPath);
            return words;
        }
        catch (Exception ex)
        {
            _logger.Log(LogLevel.Error, LogCategory, $"Dictionary '{id}' could not be read.", ex);
            return null;
        }
    }
}
