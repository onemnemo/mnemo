using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Enums;
using Mnemo.Core.Models.Proofing;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Proofing;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>
/// Spelling over the macOS spell checker (NSSpellChecker), for the languages it offers.
/// <para>
/// NSSpellChecker is one shared AppKit object that is not thread safe, so every call goes through
/// one lock and runs on a thread pool thread. Each word is checked on its own with its language
/// passed in, so the checker's current language is never changed. Learn and ignore are never
/// called, which keeps personal words and note ignores in Mnemo and out of the macOS dictionary.
/// </para>
/// <para>
/// The language list is read again after a short while, so a language added in macOS settings
/// shows up without a restart. A call that fails marks its language broken for the life of the
/// process.
/// </para>
/// </summary>
public sealed class MacSpellCheckerEngine : IProofingEngine
{
    private const string SpellingKind = "spelling";
    private const string ErrorTone = "error";
    private const string LogCategory = "Proofing";
    private const string WarmWord = "the";
    private static readonly TimeSpan LanguageCacheLifetime = TimeSpan.FromSeconds(10);

    // The language list is read every few seconds, so a failure is logged once per process.
    private static int _listFailureLogged;

    private readonly ILoggerService _logger;
    private readonly INativeSpellChecker _native;
    private readonly object _gate = new();
    private readonly ConcurrentDictionary<string, LanguageState> _states = new(StringComparer.OrdinalIgnoreCase);
    private IReadOnlyDictionary<string, string> _supported = new Dictionary<string, string>();
    private long _readAt;
    private bool _read;

    public MacSpellCheckerEngine(ILoggerService logger)
        : this(logger, CreateNative())
    {
    }

    // The native checker is a seam for tests.
    internal MacSpellCheckerEngine(ILoggerService logger, INativeSpellChecker native)
    {
        _logger = logger;
        _native = native;
    }

    public string Id => "macos";

    public IReadOnlyList<string> Languages => [.. Supported().Keys.Order(StringComparer.OrdinalIgnoreCase)];

    public int Priority(string language) => ProofingEnginePriorities.System;

    public string SourceOf(string language) => ProofingLanguageSource.System;

    public bool IsReady(string language) =>
        _states.TryGetValue(language, out var state) && state == LanguageState.Ready;

    public bool HasFailed(string language) =>
        _states.TryGetValue(language, out var state) && state == LanguageState.Broken;

    public async ValueTask<IReadOnlyList<ProofingIssue>> CheckAsync(string language, string text, CancellationToken ct)
    {
        if (!TryResolve(language, out var native))
            return [];

        // An empty check is how the status route asks an engine to warm a language.
        if (string.IsNullOrEmpty(text))
            return await Task.Run(() => Warm(language, native), ct).ConfigureAwait(false);

        var tokens = ProofingTokenizer.Tokenize(text, ct);
        if (tokens.Count == 0)
            return [];

        return await Task.Run(() => CheckTokens(language, native, text, tokens, ct), ct).ConfigureAwait(false);
    }

    public async ValueTask<IReadOnlyList<ProofingFix>> SuggestAsync(
        string language,
        ProofingIssue issue,
        string text,
        CancellationToken ct)
    {
        if (!TryResolve(language, out var native) || string.IsNullOrEmpty(issue.Text))
            return [];

        var word = HunspellProofingEngine.Composed(issue.Text);
        var guesses = await Task.Run(() => Guess(language, native, word), ct).ConfigureAwait(false);
        return [.. MacSpellTags.Suggestions(guesses, word, ProofingService.MaxSuggestions).Select(s => new ProofingFix(s, null))];
    }

    private static INativeSpellChecker CreateNative() =>
        OperatingSystem.IsMacOS()
            ? new ObjcSpellChecker()
            : throw new PlatformNotSupportedException("The macOS spell checker needs macOS.");

    private bool TryResolve(string language, out string native)
    {
        native = string.Empty;
        if (HasFailed(language) || !Supported().TryGetValue(language, out var tag))
            return false;

        native = tag;
        return true;
    }

    private IReadOnlyList<ProofingIssue> Warm(string language, string native)
    {
        try
        {
            lock (_gate)
                _native.IsMisspelled(native, WarmWord);

            _states.TryAdd(language, LanguageState.Ready);
        }
        catch (Exception ex) when (IsNativeFailure(ex))
        {
            MarkBroken(language, ex);
        }

        return [];
    }

    private IReadOnlyList<ProofingIssue> CheckTokens(
        string language,
        string native,
        string text,
        IReadOnlyList<ProofingToken> tokens,
        CancellationToken ct)
    {
        var issues = new List<ProofingIssue>();
        try
        {
            foreach (var token in tokens)
            {
                ct.ThrowIfCancellationRequested();

                var word = text[token.Start..token.End];
                bool misspelled;
                lock (_gate)
                    misspelled = _native.IsMisspelled(native, HunspellProofingEngine.Composed(word));

                if (!misspelled)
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
        }
        catch (Exception ex) when (IsNativeFailure(ex))
        {
            MarkBroken(language, ex);
            return [];
        }

        _states.TryAdd(language, LanguageState.Ready);
        return issues;
    }

    private IReadOnlyList<string> Guess(string language, string native, string word)
    {
        try
        {
            lock (_gate)
                return _native.Guesses(native, word);
        }
        catch (Exception ex) when (IsNativeFailure(ex))
        {
            MarkBroken(language, ex);
            return [];
        }
    }

    private static bool IsNativeFailure(Exception ex) =>
        ex is DllNotFoundException or EntryPointNotFoundException or InvalidOperationException or PlatformNotSupportedException;

    private void MarkBroken(string language, Exception ex)
    {
        _logger.Log(LogLevel.Error, LogCategory, $"The macOS spell checker for '{language}' failed.", ex);
        _states[language] = LanguageState.Broken;
    }

    private IReadOnlyDictionary<string, string> Supported()
    {
        lock (_gate)
        {
            if (_read && Environment.TickCount64 - _readAt < LanguageCacheLifetime.TotalMilliseconds)
                return _supported;

            _read = true;
            _readAt = Environment.TickCount64;
            try
            {
                _supported = MacSpellTags.Published(_native.AvailableLanguages());
            }
            catch (Exception ex) when (IsNativeFailure(ex))
            {
                if (Interlocked.Exchange(ref _listFailureLogged, 1) == 0)
                    _logger.Log(LogLevel.Error, LogCategory, "The macOS spell checker languages could not be read.", ex);
            }

            return _supported;
        }
    }

    private enum LanguageState
    {
        Ready,
        Broken,
    }
}
