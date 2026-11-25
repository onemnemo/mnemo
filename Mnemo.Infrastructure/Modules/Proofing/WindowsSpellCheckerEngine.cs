using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Runtime.Versioning;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Enums;
using Mnemo.Core.Models.Proofing;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Proofing;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>
/// Spelling over the Windows Spell Checking API, for the languages the person has installed in
/// Windows.
/// <para>
/// One checker is created per language, on first use and off the calling thread. Each checker is
/// used behind its own lock because the API gives no promise about concurrent calls. Only
/// <c>Check</c> and <c>Suggest</c> are called: the checker's own <c>Add</c>, <c>Ignore</c> and
/// <c>AutoCorrect</c> are left alone, so personal words and note ignores stay in Mnemo and nothing
/// reaches the Windows user dictionary.
/// </para>
/// <para>
/// The supported list is read again after a short while, so a language added in Windows settings
/// shows up without a restart. A checker that cannot be created, or that throws a COM error, marks
/// its language broken for the life of the process.
/// </para>
/// </summary>
[SupportedOSPlatform("windows")]
public sealed class WindowsSpellCheckerEngine : IProofingEngine, IDisposable
{
    /// <summary>Priority of the system checker, above bundled dictionaries and below imported ones.</summary>
    public const int SystemPriority = 200;

    private const string SpellingKind = "spelling";
    private const string ErrorTone = "error";
    private const string LogCategory = "Proofing";
    private static readonly TimeSpan LanguageCacheLifetime = TimeSpan.FromSeconds(10);

    private readonly ILoggerService _logger;
    private readonly Func<ISpellCheckerFactory?> _createFactory;
    private readonly object _factoryGate = new();
    private readonly ConcurrentDictionary<string, Lazy<Task<Checker?>>> _checkers = new(StringComparer.OrdinalIgnoreCase);
    private ISpellCheckerFactory? _factory;
    private bool _factoryFailed;
    private bool _disposed;
    private IReadOnlyDictionary<string, string> _supported = new Dictionary<string, string>();
    private long _readAt;
    private bool _read;

    public WindowsSpellCheckerEngine(ILoggerService logger)
        : this(logger, SpellCheckerFactoryClass.Create)
    {
    }

    // The factory provider is a seam for tests.
    internal WindowsSpellCheckerEngine(ILoggerService logger, Func<ISpellCheckerFactory?> createFactory)
    {
        _logger = logger;
        _createFactory = createFactory;
    }

    public string Id => "windows";

    public IReadOnlyList<string> Languages => [.. Supported().Keys.Order(StringComparer.OrdinalIgnoreCase)];

    public int Priority(string language) => SystemPriority;

    public string SourceOf(string language) => ProofingLanguageSource.System;

    public bool IsReady(string language) =>
        _checkers.TryGetValue(language, out var slot)
        && slot.IsValueCreated
        && slot.Value is { IsCompletedSuccessfully: true, Result: not null };

    public bool HasFailed(string language) =>
        _checkers.TryGetValue(language, out var slot)
        && slot.IsValueCreated
        && (slot.Value is { IsFaulted: true } || slot.Value is { IsCompletedSuccessfully: true, Result: null });

    public async ValueTask<IReadOnlyList<ProofingIssue>> CheckAsync(string language, string text, CancellationToken ct)
    {
        // The checker is created before the empty-text shortcut because an empty check is how the
        // status route asks an engine to warm a language.
        var checker = await LoadAsync(language, ct).ConfigureAwait(false);
        if (checker is null || string.IsNullOrEmpty(text))
            return [];

        var tokens = ProofingTokenizer.Tokenize(text, ct);
        if (tokens.Count == 0)
            return [];

        return await Task.Run(() => CheckTokens(language, checker, text, tokens, ct), ct).ConfigureAwait(false);
    }

    public async ValueTask<IReadOnlyList<ProofingFix>> SuggestAsync(
        string language,
        ProofingIssue issue,
        string text,
        CancellationToken ct)
    {
        var checker = await LoadAsync(language, ct).ConfigureAwait(false);
        if (checker is null || string.IsNullOrEmpty(issue.Text))
            return [];

        var word = HunspellProofingEngine.Composed(issue.Text);
        var suggestions = await Task.Run(() => SuggestWords(language, checker, word, ct), ct).ConfigureAwait(false);
        return [.. suggestions.Select(s => new ProofingFix(s, null))];
    }

    public void Dispose()
    {
        lock (_factoryGate)
        {
            if (_disposed)
                return;

            _disposed = true;
            foreach (var slot in _checkers.Values)
            {
                if (slot.IsValueCreated && slot.Value is { IsCompletedSuccessfully: true, Result: { } checker })
                {
                    Release(checker);
                }
            }

            _checkers.Clear();
            if (_factory is not null && Marshal.IsComObject(_factory))
                Marshal.FinalReleaseComObject(_factory);

            _factory = null;
        }
    }

    internal void Plant(string language, Task<Checker?> creation)
    {
        var slot = new Lazy<Task<Checker?>>(() => creation);
        _ = slot.Value;
        _checkers[language] = slot;
    }

    private static void Release(Checker checker)
    {
        lock (checker.Gate)
        {
            if (checker.Released)
                return;

            checker.Released = true;
            if (Marshal.IsComObject(checker.Com))
                Marshal.FinalReleaseComObject(checker.Com);
        }
    }

    private IReadOnlyList<ProofingIssue> CheckTokens(
        string language,
        Checker checker,
        string text,
        IReadOnlyList<ProofingToken> tokens,
        CancellationToken ct)
    {
        var issues = new List<ProofingIssue>();
        try
        {
            lock (checker.Gate)
            {
                if (checker.Released)
                    return [];

                foreach (var token in tokens)
                {
                    ct.ThrowIfCancellationRequested();

                    var word = text[token.Start..token.End];
                    if (!IsMisspelled(checker.Com, HunspellProofingEngine.Composed(word)))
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
        }
        catch (Exception ex) when (IsComFailure(ex))
        {
            MarkBroken(language, checker, ex);
            return [];
        }

        return issues;
    }

    private IReadOnlyList<string> SuggestWords(string language, Checker checker, string word, CancellationToken ct)
    {
        var found = new List<string>();
        try
        {
            lock (checker.Gate)
            {
                if (checker.Released)
                    return [];

                var list = checker.Com.Suggest(word);
                try
                {
                    var buffer = new string[1];
                    while (found.Count < ProofingService.MaxSuggestions && list.Next(1, buffer, IntPtr.Zero) == 0)
                    {
                        ct.ThrowIfCancellationRequested();
                        if (!string.Equals(buffer[0], word, StringComparison.Ordinal))
                            found.Add(buffer[0]);
                    }
                }
                finally
                {
                    if (Marshal.IsComObject(list))
                        Marshal.ReleaseComObject(list);
                }
            }
        }
        catch (Exception ex) when (IsComFailure(ex))
        {
            MarkBroken(language, checker, ex);
            return [];
        }

        return found;
    }

    // Only the two actions that point at a wrong word count. A repeated word comes back as a delete
    // and is not a spelling mistake.
    private static bool IsMisspelled(ISpellChecker checker, string word)
    {
        var errors = checker.Check(word);
        try
        {
            var misspelled = false;
            while (errors.Next(out var error) == 0 && error is not null)
            {
                try
                {
                    var action = error.CorrectiveAction();
                    misspelled |= action is CorrectiveAction.GetSuggestions or CorrectiveAction.Replace;
                }
                finally
                {
                    Marshal.ReleaseComObject(error);
                }
            }

            return misspelled;
        }
        finally
        {
            Marshal.ReleaseComObject(errors);
        }
    }

    private async Task<Checker?> LoadAsync(string language, CancellationToken ct)
    {
        if (!Supported().TryGetValue(language, out var tag))
            return null;

        var slot = _checkers.GetOrAdd(language, _ => new Lazy<Task<Checker?>>(() => Task.Run(() => Create(language, tag))));
        try
        {
            return await slot.Value.WaitAsync(ct).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            return null;
        }
    }

    private static bool IsComFailure(Exception ex) =>
        ex is COMException or ArgumentException or InvalidCastException or UnauthorizedAccessException or InvalidComObjectException;

    private Checker? Create(string language, string tag)
    {
        try
        {
            ISpellCheckerFactory? factory;
            lock (_factoryGate)
                factory = _disposed ? null : Factory();

            if (factory is null)
                return null;

            var checker = new Checker(factory.CreateSpellChecker(tag));
            lock (_factoryGate)
            {
                if (!_disposed)
                    return checker;
            }

            Release(checker);
            return null;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.Log(LogLevel.Error, LogCategory, $"The Windows spell checker for '{language}' could not be created.", ex);
            return null;
        }
    }

    private void MarkBroken(string language, Checker checker, Exception ex)
    {
        _logger.Log(LogLevel.Error, LogCategory, $"The Windows spell checker for '{language}' failed.", ex);
        var failed = new Lazy<Task<Checker?>>(() => Task.FromResult<Checker?>(null));
        _ = failed.Value;
        _checkers[language] = failed;
        Release(checker);
    }

    private IReadOnlyDictionary<string, string> Supported()
    {
        lock (_factoryGate)
        {
            if (_disposed || (_read && Environment.TickCount64 - _readAt < LanguageCacheLifetime.TotalMilliseconds))
                return _supported;

            _read = true;
            _readAt = Environment.TickCount64;
            var supported = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            try
            {
                if (Factory() is { } factory)
                {
                    var list = factory.SupportedLanguages();
                    try
                    {
                        var buffer = new string[1];
                        while (list.Next(1, buffer, IntPtr.Zero) == 0)
                            supported.TryAdd(Canonical(buffer[0]), buffer[0]);
                    }
                    finally
                    {
                        if (Marshal.IsComObject(list))
                            Marshal.ReleaseComObject(list);
                    }
                }
            }
            catch (COMException ex)
            {
                _logger.Log(LogLevel.Error, LogCategory, "The Windows spell checker languages could not be read.", ex);
                return _supported;
            }

            _supported = supported;
            return _supported;
        }
    }

    /// <summary>The system factory, created once. Null on a machine with no spell checking service. Caller holds the gate.</summary>
    private ISpellCheckerFactory? Factory()
    {
        if (_factory is not null || _factoryFailed)
            return _factory;

        try
        {
            _factory = _createFactory();
        }
        catch (Exception ex) when (ex is COMException or TypeLoadException or InvalidCastException)
        {
            _factoryFailed = true;
            _logger.Log(LogLevel.Warning, LogCategory, "The Windows spell checking service is not available.", ex);
        }

        return _factory;
    }

    private static string Canonical(string tag)
    {
        try
        {
            var name = CultureInfo.GetCultureInfo(tag, predefinedOnly: true).Name;
            return name.Length > 0 ? name : tag;
        }
        catch (CultureNotFoundException)
        {
            return tag;
        }
    }

    internal sealed class Checker(ISpellChecker com)
    {
        public ISpellChecker Com { get; } = com;

        public object Gate { get; } = new();

        /// <summary>Set under <see cref="Gate"/> once the COM object is released.</summary>
        public bool Released { get; set; }
    }
}
