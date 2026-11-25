using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Proofing;
using Mnemo.Infrastructure.Modules.Proofing;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Proofing;

public sealed class MacSpellCheckerEngineTests
{
    [Theory]
    [InlineData("en_US", "en-US")]
    [InlineData("en-us", "en-US")]
    [InlineData("en", "en-US")]
    [InlineData("nb", "nb-NO")]
    [InlineData("de", "de-DE")]
    [InlineData("en_GB", "en-GB")]
    [InlineData("pt_BR", "pt-BR")]
    [InlineData("  es_ES ", "es-ES")]
    public void NamesBecomeSpecificCultureTags(string native, string expected) =>
        Assert.Equal(expected, MacSpellTags.Tag(native));

    [Theory]
    [InlineData("")]
    [InlineData("  ")]
    [InlineData("not a language")]
    [InlineData("12_34")]
    public void NamesThatAreNoCultureHaveNoTag(string native) =>
        Assert.Null(MacSpellTags.Tag(native));

    [Fact]
    public void PublishingMapsEachTagToItsNativeName()
    {
        var published = MacSpellTags.Published(["en", "en_GB", "nb", "de", "fr"]);

        Assert.Equal(
            ["de-DE=de", "en-GB=en_GB", "en-US=en", "fr-FR=fr", "nb-NO=nb"],
            published.OrderBy(p => p.Key, StringComparer.Ordinal).Select(p => $"{p.Key}={p.Value}"));
    }

    [Theory]
    [InlineData("en", "en_US")]
    [InlineData("en_US", "en")]
    public void TheNameWithARegionWinsACollision(string first, string second)
    {
        var published = MacSpellTags.Published([first, second]);

        var entry = Assert.Single(published);
        Assert.Equal("en-US", entry.Key);
        Assert.Equal("en_US", entry.Value);
    }

    [Fact]
    public void PublishingDropsNamesThatAreNoCulture()
    {
        var published = MacSpellTags.Published(["", "not a language", "nb"]);

        Assert.Equal(["nb-NO"], published.Keys);
    }

    [Fact]
    public void SuggestionsDropBlanksRepeatsAndTheWordAndStopAtTheLimit()
    {
        var kept = MacSpellTags.Suggestions(["the", "", "teh", "then", "the", "them", " ", "they", "thee"], "teh", 3);

        Assert.Equal(["the", "then", "them"], kept);
    }

    [Fact]
    public void ItReportsTheSystemSourceAndAboveBundledPriority()
    {
        var engine = Engine(new FakeNative());

        Assert.Equal(ProofingLanguageSource.System, engine.SourceOf("en-US"));
        Assert.True(engine.Priority("en-US") > ProofingEnginePriorities.Bundled);
        Assert.True(engine.Priority("en-US") < ProofingEnginePriorities.Imported);
    }

    [Fact]
    public void ItListsTheSpecificTagsWithoutDuplicates()
    {
        var engine = Engine(new FakeNative("en_US", "en", "nb", "de", "pt_BR"));

        Assert.Equal(["de-DE", "en-US", "nb-NO", "pt-BR"], engine.Languages);
    }

    [Fact]
    public async Task ABareNameIsPassedToTheCheckerAsItIs()
    {
        var native = new FakeNative("nb");
        var engine = Engine(native);

        await engine.CheckAsync("nb-NO", "et ord", CancellationToken.None);

        Assert.All(native.LanguagesAsked, l => Assert.Equal("nb", l));
        Assert.True(engine.IsReady("nb-NO"));
    }

    [Fact]
    public async Task MisspelledWordsMapToIssuesAtTheirOffsets()
    {
        var native = new FakeNative("en_US") { Misspelled = { "jumpd" } };
        var engine = Engine(native);
        const string text = "The quick fox jumpd over it.";

        var issue = Assert.Single(await engine.CheckAsync("en-US", text, CancellationToken.None));

        Assert.Equal("jumpd", issue.Text);
        Assert.Equal(text.IndexOf("jumpd", StringComparison.Ordinal), issue.Start);
        Assert.Equal(issue.Start + 5, issue.End);
        Assert.Equal("spelling", issue.Kind);
        Assert.Contains("en_US", native.LanguagesAsked);
        Assert.True(engine.IsReady("en-US"));
        Assert.False(engine.HasFailed("en-US"));
    }

    [Fact]
    public async Task ALanguageTheSystemDoesNotListAnswersNothing()
    {
        var engine = Engine(new FakeNative("en_US"));

        Assert.Empty(await engine.CheckAsync("qq-QQ", "anything", CancellationToken.None));
        Assert.False(engine.IsReady("qq-QQ"));
        Assert.False(engine.HasFailed("qq-QQ"));
    }

    [Fact]
    public async Task AnEmptyCheckWarmsTheLanguage()
    {
        var engine = Engine(new FakeNative("en_US"));

        Assert.False(engine.IsReady("en-US"));
        await engine.CheckAsync("en-US", string.Empty, CancellationToken.None);

        Assert.True(engine.IsReady("en-US"));
    }

    [Fact]
    public async Task SuggestionsLeaveOutTheWordItself()
    {
        var native = new FakeNative("en_US") { Guessed = ["teh", "the", "tea", "the"] };
        var engine = Engine(native);
        var issue = new ProofingIssue(0, 3, "teh", "spelling", "error", null, null, null, []);

        var fixes = await engine.SuggestAsync("en-US", issue, "teh", CancellationToken.None);

        Assert.Equal(["the", "tea"], fixes.Select(f => f.Replacement));
    }

    [Fact]
    public async Task AFailingCheckMarksTheLanguageBroken()
    {
        var native = new FakeNative("en_US") { Fail = new InvalidOperationException("no checker") };
        var engine = Engine(native);

        Assert.Empty(await engine.CheckAsync("en-US", "some words", CancellationToken.None));

        Assert.True(engine.HasFailed("en-US"));
        Assert.False(engine.IsReady("en-US"));
    }

    [Fact]
    public async Task AFailingSuggestionMarksTheLanguageBroken()
    {
        var native = new FakeNative("en_US") { Fail = new EntryPointNotFoundException() };
        var engine = Engine(native);
        var issue = new ProofingIssue(0, 3, "teh", "spelling", "error", null, null, null, []);

        Assert.Empty(await engine.SuggestAsync("en-US", issue, "teh", CancellationToken.None));

        Assert.True(engine.HasFailed("en-US"));
    }

    [Fact]
    public async Task ConcurrentChecksNeverOverlapInTheNativeChecker()
    {
        var native = new FakeNative("en_US") { Misspelled = { "speling" } };
        var engine = Engine(native);
        var runs = Enumerable.Range(0, 16)
            .Select(_ => engine.CheckAsync("en-US", "a speling mistake here", CancellationToken.None).AsTask());
        var results = await Task.WhenAll(runs);

        Assert.All(results, r => Assert.Equal("speling", Assert.Single(r).Text));
        Assert.Equal(1, native.MaxConcurrent);
    }

    private static MacSpellCheckerEngine Engine(INativeSpellChecker native) => new(new SilentLogger(), native);

    [MacSpellingFact("en-US")]
    public async Task TheSystemCheckerFlagsAMisspellingAndOffersTheWord()
    {
        var engine = new MacSpellCheckerEngine(new SilentLogger());
        const string text = "The quick brown fox jumpd over it.";

        var issue = Assert.Single(await engine.CheckAsync("en-US", text, CancellationToken.None));
        Assert.Equal("jumpd", issue.Text);
        Assert.Equal(text.IndexOf("jumpd", StringComparison.Ordinal), issue.Start);

        var fixes = await engine.SuggestAsync("en-US", issue, text, CancellationToken.None);
        Assert.Contains(fixes, f => f.Replacement == "jumped");
        Assert.True(fixes.Count <= ProofingService.MaxSuggestions);
    }

    [MacSpellingFact]
    public void TheSystemCheckerListsUsableTags()
    {
        var languages = new MacSpellCheckerEngine(new SilentLogger()).Languages;

        Assert.NotEmpty(languages);
        Assert.Contains("en-US", languages, StringComparer.OrdinalIgnoreCase);
        Assert.Equal(languages.Count, languages.Distinct(StringComparer.OrdinalIgnoreCase).Count());
    }

    private sealed class FakeNative(params string[] languages) : INativeSpellChecker
    {
        private readonly object _sync = new();
        private int _inside;

        public HashSet<string> Misspelled { get; } = [];

        public IReadOnlyList<string> Guessed { get; set; } = [];

        public Exception? Fail { get; set; }

        public int MaxConcurrent { get; private set; }

        public List<string> LanguagesAsked { get; } = [];

        public IReadOnlyList<string> AvailableLanguages() => languages;

        public bool IsMisspelled(string nativeLanguage, string word)
        {
            Enter();
            try
            {
                if (Fail is not null)
                    throw Fail;

                lock (_sync)
                    LanguagesAsked.Add(nativeLanguage);

                Thread.Sleep(1);
                return Misspelled.Contains(word);
            }
            finally
            {
                Interlocked.Decrement(ref _inside);
            }
        }

        public IReadOnlyList<string> Guesses(string nativeLanguage, string word) =>
            Fail is not null ? throw Fail : Guessed;

        private void Enter()
        {
            var now = Interlocked.Increment(ref _inside);
            lock (_sync)
                MaxConcurrent = Math.Max(MaxConcurrent, now);
        }
    }
}
