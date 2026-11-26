using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices.ComTypes;
using System.Runtime.Versioning;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Proofing;
using Mnemo.Infrastructure.Modules.Proofing;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Proofing;

[SupportedOSPlatform("windows")]
public sealed class WindowsSpellCheckerEngineTests : IDisposable
{
    private readonly WindowsSpellCheckerEngine? _engine;

    public WindowsSpellCheckerEngineTests()
    {
        if (OperatingSystem.IsWindows())
            _engine = new WindowsSpellCheckerEngine(new SilentLogger());
    }

    public void Dispose() => _engine?.Dispose();

    private WindowsSpellCheckerEngine Engine() => _engine!;

    [WindowsSpellingFact]
    public void ItReportsTheSystemSourceAndAboveBundledPriority()
    {
        Assert.Equal(ProofingLanguageSource.System, _engine!.SourceOf("en-US"));
        Assert.True(_engine.Priority("en-US") > ProofingEnginePriorities.Bundled);
        Assert.True(_engine.Priority("en-US") < ProofingEnginePriorities.Imported);
    }

    [WindowsSpellingFact]
    public void ItListsCanonicalTagsWithoutDuplicates()
    {
        var languages = Engine().Languages;

        Assert.Equal(languages.Count, languages.Distinct(StringComparer.OrdinalIgnoreCase).Count());
        Assert.All(languages, l => Assert.False(string.IsNullOrWhiteSpace(l)));
    }

    [WindowsSpellingFact("en-US")]
    public async Task ItFlagsAMisspellingAtTheRightOffsetAndAcceptsARealWord()
    {
        var engine = Engine();
        const string text = "The quick brown fox jumpd over it.";
        var issues = await engine.CheckAsync("en-US", text, CancellationToken.None);

        var issue = Assert.Single(issues);
        Assert.Equal("jumpd", issue.Text);
        Assert.Equal(text.IndexOf("jumpd", StringComparison.Ordinal), issue.Start);
        Assert.Equal("spelling", issue.Kind);
        Assert.True(engine.IsReady("en-US"));
        Assert.False(engine.HasFailed("en-US"));
    }

    [WindowsSpellingFact("en-US")]
    public async Task ARepeatedWordIsNotASpellingMistake()
    {
        var engine = Engine();
        Assert.Empty(await engine.CheckAsync("en-US", "this is is fine", CancellationToken.None));
    }

    [WindowsSpellingFact("en-US")]
    public async Task SuggestionsLeaveOutTheWordItself()
    {
        var engine = Engine();
        const string text = "teh";
        var issue = new ProofingIssue(0, 3, text, "spelling", "error", null, null, null, []);
        var fixes = await engine.SuggestAsync("en-US", issue, text, CancellationToken.None);

        Assert.NotEmpty(fixes);
        Assert.True(fixes.Count <= ProofingService.MaxSuggestions);
        Assert.DoesNotContain(fixes, f => f.Replacement == text);
        Assert.Contains(fixes, f => f.Replacement == "the");
    }

    [WindowsSpellingFact]
    public async Task ALanguageWindowsDoesNotListAnswersNothing()
    {
        var engine = Engine();

        Assert.Empty(await engine.CheckAsync("qq-QQ", "anything", CancellationToken.None));
        Assert.False(engine.IsReady("qq-QQ"));
        Assert.False(engine.HasFailed("qq-QQ"));
    }

    [WindowsSpellingFact]
    public async Task AnEmptyCheckWarmsTheLanguage()
    {
        var engine = Engine();
        var language = engine.Languages[0];

        Assert.False(engine.IsReady(language));
        await engine.CheckAsync(language, string.Empty, CancellationToken.None);

        Assert.True(engine.IsReady(language));
    }

    [WindowsSpellingFact("en-US")]
    public async Task ConcurrentChecksOnOneLanguageAllAnswer()
    {
        var engine = Engine();
        var runs = Enumerable.Range(0, 16)
            .Select(_ => engine.CheckAsync("en-US", "a speling mistake here", CancellationToken.None).AsTask());
        var results = await Task.WhenAll(runs);

        Assert.All(results, r => Assert.Equal("speling", Assert.Single(r).Text));
    }

    [WindowsOnlyFact]
    public async Task ACreationFailureThatIsNotComMarksTheLanguageBroken()
    {
        using var engine = new WindowsSpellCheckerEngine(
            new SilentLogger(),
            () => new FakeFactory(["en-US"], _ => throw new InvalidOperationException("no checker")));

        Assert.Empty(await engine.CheckAsync("en-US", string.Empty, CancellationToken.None));

        Assert.True(engine.HasFailed("en-US"));
        Assert.False(engine.IsReady("en-US"));
    }

    [WindowsOnlyFact]
    public async Task ACheckerThatThrowsAnArgumentExceptionMarksTheLanguageBroken()
    {
        using var engine = new WindowsSpellCheckerEngine(
            new SilentLogger(),
            () => new FakeFactory(["en-US"], _ => new ThrowingChecker()));

        Assert.Empty(await engine.CheckAsync("en-US", "some words", CancellationToken.None));

        Assert.True(engine.HasFailed("en-US"));
    }

    [WindowsOnlyFact]
    public async Task ABrokenSystemCheckerLeavesTheBundledDictionaryCheckingTheLanguage()
    {
        var settings = new MemorySettings();
        using var system = new WindowsSpellCheckerEngine(
            new SilentLogger(),
            () => new FakeFactory(["en-US"], _ => throw new InvalidOperationException("no checker")));
        var bundled = new HunspellProofingEngine(new ProofingDictionaryCatalog(), new SilentLogger());
        var service = new ProofingService(
            new ProofingEngineRegistry([bundled, system]),
            new ProofingDictionaryCatalog(),
            new PersonalDictionaryService(settings),
            new NoteIgnoreService(settings),
            new NoteLanguageService(settings),
            settings);

        // The first look is what finds out the system checker cannot be created.
        await service.CheckAsync(["en-US"], null, "teh", CancellationToken.None);
        Assert.True(system.HasFailed("en-US"));

        var issues = await service.CheckAsync(["en-US"], null, "teh", CancellationToken.None);
        var status = await service.GetStatusAsync(null, CancellationToken.None);

        Assert.Equal("teh", Assert.Single(issues).Text);
        Assert.NotEqual(ProofingLanguageState.Broken, status.Languages.Single(l => l.Id == "en-US").State);
    }

    [WindowsOnlyFact]
    public void AFaultedCreationTaskCountsAsFailed()
    {
        using var engine = new WindowsSpellCheckerEngine(new SilentLogger(), () => null);
        engine.Plant("en-US", Task.FromException<WindowsSpellCheckerEngine.Checker?>(new InvalidOperationException("boom")));

        Assert.True(engine.HasFailed("en-US"));
        Assert.False(engine.IsReady("en-US"));
    }

    [SupportedOSPlatform("windows")]
    private sealed class FakeFactory(string[] languages, Func<string, ISpellChecker> create) : ISpellCheckerFactory
    {
        public IEnumString SupportedLanguages() => new FakeEnum(languages);

        public int IsSupported(string languageTag, out bool supported)
        {
            supported = languages.Contains(languageTag);
            return 0;
        }

        public ISpellChecker CreateSpellChecker(string languageTag) => create(languageTag);
    }

    [SupportedOSPlatform("windows")]
    private sealed class ThrowingChecker : ISpellChecker
    {
        public string LanguageTag() => "en-US";

        public IEnumSpellingError Check(string text) => throw new ArgumentException("bad text");

        public IEnumString Suggest(string word) => throw new ArgumentException("bad word");
    }

    private sealed class FakeEnum(IReadOnlyList<string> items) : IEnumString
    {
        private int _index;

        public int Next(int celt, string[] rgelt, IntPtr pceltFetched)
        {
            if (_index >= items.Count)
                return 1;

            rgelt[0] = items[_index++];
            return 0;
        }

        public int Skip(int celt) => 0;

        public void Reset() => _index = 0;

        public void Clone(out IEnumString ppenum) => ppenum = new FakeEnum(items);
    }
}
